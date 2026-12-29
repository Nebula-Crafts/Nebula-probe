import http from "node:http";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/sqlite";
import { NotifierService } from "../src/services/notifier";
import { ProbeScheduler } from "../src/services/probeScheduler";
import { TelemetryHub } from "../src/services/telemetryHub";

describe("Nebula-probe backend structural boundaries & end-to-end flows", () => {
  const config = loadConfig({
    dbPath: ":memory:",
    jwtSecret: "a".repeat(64),
    agentSecret: "b".repeat(64),
  });
  const db = new AppDatabase(":memory:");
  const notifier = new NotifierService(db);
  const hub = new TelemetryHub(db, notifier);
  const scheduler = new ProbeScheduler(db, hub, notifier, 20, 1000);
  const app = createApp({ config, db, hub, notifier, scheduler });

  let probeServer: http.Server;
  let probePort = 0;
  let openTcpServer: net.Server;
  let openTcpPort = 0;

  beforeAll(async () => {
    probeServer = http.createServer((_, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
    });
    await new Promise<void>((resolve) => probeServer.listen(0, "127.0.0.1", resolve));
    probePort = (probeServer.address() as net.AddressInfo).port;

    openTcpServer = net.createServer();
    await new Promise<void>((resolve) => openTcpServer.listen(0, "127.0.0.1", resolve));
    openTcpPort = (openTcpServer.address() as net.AddressInfo).port;
  });

  afterAll(() => {
    probeServer.close();
    openTcpServer.close();
    db.close();
  });

  it("rejects unauthenticated requests structurally with no suffix bypass", async () => {
    for (const path of ["/api/monitors", "/api/agents", "/api/security/events", "/api/users", "/api/monitors/status"]) {
      const res = await app.request(path);
      expect(res.status).toBe(401);
    }
    const health = await app.request("/api/health");
    expect(health.status).toBe(200);
  });

  it("runs complete login -> monitor probe -> agent 1s ingest -> external port audit -> security -> backup restore", async () => {
    const loginRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    expect(loginRes.status).toBe(200);
    const { token } = (await loginRes.json()) as { token: string };
    const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // 1. Monitor create & sub-ms probe
    const monCreate = await app.request("/api/monitors", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Local Test Target",
        url: `http://127.0.0.1:${probePort}/health`,
        method: "GET",
        intervalSec: 1,
        timeoutSec: 5,
        expectedStatus: 200,
      }),
    });
    expect(monCreate.status).toBe(201);
    const { monitor } = (await monCreate.json()) as { monitor: { id: number } };

    const checkRes = await app.request(`/api/monitors/${monitor.id}/check`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(checkRes.status).toBe(200);
    const checkJson = (await checkRes.json()) as { result: { status: string; responseMs: number } };
    expect(checkJson.result.status).toBe("up");
    expect(checkJson.result.responseMs).toBeGreaterThanOrEqual(0);

    // 2. Agent token -> register -> 1s telemetry -> ports + external TCP audit -> security attack events
    const tokRes = await app.request("/api/agents/token", { method: "POST", headers: authHeaders });
    const { token: agentToken } = (await tokRes.json()) as { token: string };
    expect(agentToken.startsWith("nebula_")).toBe(true);

    const regRes = await app.request("/api/agent/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: agentToken,
        name: "test-node-1",
        hostname: "test-node-1",
        os: "linux",
        version: "Ubuntu 24.04",
        ipAddresses: ["127.0.0.1"],
        publicIp: "127.0.0.1",
        intervalSec: 1,
      }),
    });
    expect(regRes.status).toBe(201);
    const { agent } = (await regRes.json()) as { agent: { id: number } };

    const ingestHeaders = { "Content-Type": "application/json", "X-Agent-Token": agentToken };
    const telRes = await app.request("/api/agent/ingest", {
      method: "POST",
      headers: ingestHeaders,
      body: JSON.stringify({
        kind: "telemetry",
        frame: {
          ts: Date.now(),
          cpuUsage: 24.5,
          cpuCores: 4,
          memTotal: 8_000_000_000,
          memUsed: 3_000_000_000,
          memFree: 5_000_000_000,
          memUsageRate: 37.5,
          rxRate: 12000,
          txRate: 8000,
        },
      }),
    });
    expect(telRes.status).toBe(200);
    expect(hub.getLiveSeries(agent.id).length).toBe(1);

    const portsRes = await app.request("/api/agent/ingest", {
      method: "POST",
      headers: ingestHeaders,
      body: JSON.stringify({
        kind: "ports",
        ports: [
          { port: openTcpPort, protocol: "tcp", bindAddress: "0.0.0.0", processName: "test-svc", pid: 100 },
          { port: 6379, protocol: "tcp", bindAddress: "127.0.0.1", processName: "redis", pid: 101 },
        ],
      }),
    });
    expect(portsRes.status).toBe(200);

    const auditRes = await app.request(`/api/agents/${agent.id}/ports/probe`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ targetHost: "127.0.0.1" }),
    });
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as { publicOpen: number; ports: Array<{ port: number; exposure: string }> };
    expect(auditJson.publicOpen).toBe(1);
    expect(auditJson.ports.find((p) => p.port === openTcpPort)?.exposure).toBe("public_open");
    expect(auditJson.ports.find((p) => p.port === 6379)?.exposure).toBe("local_only");

    const secRes = await app.request("/api/agent/ingest", {
      method: "POST",
      headers: ingestHeaders,
      body: JSON.stringify({
        kind: "security",
        events: [
          {
            sourceIp: "203.0.113.55",
            attackType: "sqli",
            severity: "critical",
            path: "/api?id=1 UNION SELECT 1",
            ruleName: "sqli-union-or-sleep",
            hitCount: 3,
          },
        ],
      }),
    });
    expect(secRes.status).toBe(200);

    const secSummary = await app.request("/api/security/summary?hours=24", { headers: authHeaders });
    const secJson = (await secSummary.json()) as { totals: { hits: number; uniqueIps: number } };
    expect(secJson.totals.hits).toBe(3);
    expect(secJson.totals.uniqueIps).toBe(1);

    // 3. Public isolation: unpublished agent cannot be queried via /api/public
    const pubDeny = await app.request(`/api/public/agents/${agent.id}/metrics`);
    expect(pubDeny.status).toBe(404);

    // 4. Backup export & restore invalidates old JWT session_version
    const expRes = await app.request("/api/backups/export", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ mode: "compact", password: "admin123" }),
    });
    expect(expRes.status).toBe(200);
    const { snapshot } = (await expRes.json()) as { snapshot: unknown };

    const restRes = await app.request("/api/backups/restore", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ password: "admin123", confirm: "REPLACE", snapshot }),
    });
    expect(restRes.status).toBe(200);

    const staleReq = await app.request("/api/auth/me", { headers: authHeaders });
    expect(staleReq.status).toBe(401);
  });
});
