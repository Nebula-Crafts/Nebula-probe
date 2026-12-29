import { performance } from "node:perf_hooks";
import { afterAll, describe, expect, it } from "vitest";
import { CCRateTracker } from "../../shared/security";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/sqlite";
import { NotifierService } from "../src/services/notifier";
import { ProbeScheduler } from "../src/services/probeScheduler";
import { TelemetryHub, type LiveSocket } from "../src/services/telemetryHub";

describe("Stress Test & Memory/Handle Leak Audit", () => {
  const config = loadConfig({
    dbPath: ":memory:",
    jwtSecret: "3".repeat(64),
    agentSecret: "4".repeat(64),
  });
  const db = new AppDatabase(":memory:");
  const notifier = new NotifierService(db);
  const hub = new TelemetryHub(db, notifier);
  const scheduler = new ProbeScheduler(db, hub, notifier, 50, 1000);
  const app = createApp({ config, db, hub, notifier, scheduler });

  afterAll(() => {
    db.close();
  });

  it("handles 500 concurrent API requests with 0% 5xx errors and fast P95 latency", async () => {
    const loginRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const headers = { Authorization: `Bearer ${token}` };

    const total = 500;
    const latencies: number[] = [];
    let errors = 0;

    const startAll = performance.now();
    await Promise.all(
      Array.from({ length: total }, async (_, idx) => {
        const ep = idx % 3 === 0 ? "/api/dashboard" : idx % 3 === 1 ? "/api/monitors" : "/api/security/summary";
        const t0 = performance.now();
        const res = await app.request(ep, { headers });
        latencies.push(performance.now() - t0);
        if (res.status >= 500 || res.status !== 200) errors++;
      })
    );
    const elapsedMs = performance.now() - startAll;
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(total * 0.95)];
    const rps = Math.round((total / elapsedMs) * 1000);

    expect(errors).toBe(0);
    expect(rps).toBeGreaterThan(200);
    expect(p95).toBeLessThan(2000);
  });

  it("bounds TelemetryHub ring buffers under 2,500 frames flood and evicts cleanly on delete/disconnect", async () => {
    const loginRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    const tokRes = await app.request("/api/agents/token", { method: "POST", headers: authHeaders });
    const { token: agentToken } = (await tokRes.json()) as { token: string };
    const regRes = await app.request("/api/agent/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: agentToken, name: "stress-node", hostname: "stress-node", os: "linux" }),
    });
    const { agent } = (await regRes.json()) as { agent: { id: number } };

    // Simulate 50 viewers connecting, receiving, and disconnecting (including closed sockets)
    const sockets: LiveSocket[] = Array.from({ length: 50 }, (_, i) => ({
      readyState: i % 5 === 0 ? 3 : 1,
      send: () => {},
    }));
    sockets.forEach((s) => hub.addViewer(s, 1));

    const now = Date.now();
    for (let i = 0; i < 2500; i++) {
      hub.ingestFrame(agent.id, 1, "stress-node", {
        ts: now + i * 1000,
        intervalSec: 1,
        cpuUsage: (i % 90) + 1,
        cpuCores: 8,
        cpuModel: "EPYC",
        memTotal: 16_000_000_000,
        memUsed: 8_000_000_000,
        memFree: 8_000_000_000,
        memUsageRate: 50,
        load1: 1.2,
        load5: 1.1,
        load15: 1.0,
        rxRate: 500_000,
        txRate: 250_000,
        disks: [],
        networks: [],
      });
    }

    // RingBuffer must never exceed 600 frames per agent
    expect(hub.getLiveSeries(agent.id, 1000).length).toBeLessThanOrEqual(600);

    // Deleting the agent must evict its in-memory ring buffer so no memory leaks
    const delRes = await app.request(`/api/agents/${agent.id}`, { method: "DELETE", headers: authHeaders });
    expect(delRes.status).toBe(200);
    expect(hub.getLiveSeries(agent.id, 1000).length).toBe(0);
    expect(hub.getLatest(agent.id)).toBeUndefined();

    // Disconnecting all viewers leaves 0 active viewer references
    sockets.forEach((s) => hub.removeViewer(s));
    expect(hub.stats().viewerCount).toBe(0);
    expect(hub.stats().bufferedAgents).toBe(0);
  });

  it("caps CCRateTracker memory under 10,000 distinct attacker IPs without unbounded leak", () => {
    const tracker = new CCRateTracker(5_000, 50);
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 10_000; i++) {
      tracker.record(
        {
          sourceIp: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`,
          method: "GET",
          path: "/api/test",
          statusCode: 200,
          userAgent: "StressBot",
          targetHost: "stress.local",
        },
        t0 + i * 2
      );
    }
    expect(tracker.size()).toBeLessThanOrEqual(4097);
  });
});
