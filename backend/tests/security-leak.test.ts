import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/sqlite";
import { NotifierService } from "../src/services/notifier";
import { ProbeScheduler } from "../src/services/probeScheduler";
import { TelemetryHub, type LiveSocket } from "../src/services/telemetryHub";

function createTestEnv() {
  const config = loadConfig({
    dbPath: ":memory:",
    jwtSecret: "1".repeat(64),
    agentSecret: "2".repeat(64),
    staticDir: path.resolve(process.cwd(), "frontend/dist"),
  });
  const db = new AppDatabase(":memory:");
  const notifier = new NotifierService(db);
  const hub = new TelemetryHub(db, notifier);
  const scheduler = new ProbeScheduler(db, hub, notifier, 20, 1000);
  const app = createApp({ config, db, hub, notifier, scheduler });
  return { config, db, hub, app };
}

describe("Core Security & Leak Audit", () => {
  const env = createTestEnv();

  afterAll(() => {
    env.db.close();
  });

  async function loginAs(username: string, password: string): Promise<string> {
    const res = await env.app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    expect(res.status).toBe(200);
    return ((await res.json()) as { token: string }).token;
  }

  it("never leaks password hashes, JWT/Agent secrets, or agent tokens in any response", async () => {
    const adminToken = await loginAs("admin", "admin123");
    const headers = { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" };

    const tokRes = await env.app.request("/api/agents/token", { method: "POST", headers });
    const { token: agentToken } = (await tokRes.json()) as { token: string };

    await env.app.request("/api/agent/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: agentToken,
        name: "audit-host",
        hostname: "internal-audit-01",
        os: "linux",
        ipAddresses: ["10.0.0.15"],
        publicIp: "203.0.113.10",
      }),
    });

    const endpoints = ["/api/dashboard", "/api/agents", "/api/agents/1", "/api/users", "/api/auth/me"];
    for (const ep of endpoints) {
      const res = await env.app.request(ep, { headers });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(env.config.jwtSecret);
      expect(text).not.toContain(env.config.agentSecret);
      expect(text).not.toContain(agentToken);
      expect(text).not.toContain("$2b$");
      expect(text).not.toContain("$2a$");
    }
  });

  it("enforces horizontal (IDOR) and vertical (RBAC) tenant boundaries", async () => {
    const adminToken = await loginAs("admin", "admin123");
    const adminHeaders = { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" };

    // Create a standard user
    const createUser = await env.app.request("/api/users", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ username: "bob", password: "bobpassword", role: "user" }),
    });
    expect(createUser.status).toBe(201);

    // Admin creates a monitor
    const createMon = await env.app.request("/api/monitors", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: "Admin Secret Service",
        url: "https://example.com/health",
        method: "GET",
        intervalSec: 30,
        timeoutSec: 5,
        expectedStatus: 200,
      }),
    });
    const { monitor } = (await createMon.json()) as { monitor: { id: number } };

    // Bob logs in
    const bobToken = await loginAs("bob", "bobpassword");
    const bobHeaders = { Authorization: `Bearer ${bobToken}`, "Content-Type": "application/json" };

    // Vertical RBAC: Bob cannot access admin-only routes
    expect((await env.app.request("/api/users", { headers: bobHeaders })).status).toBe(403);
    expect((await env.app.request("/api/settings", { headers: bobHeaders })).status).toBe(403);
    expect(
      (
        await env.app.request("/api/backups/export", {
          method: "POST",
          headers: bobHeaders,
          body: JSON.stringify({ mode: "compact", password: "bobpassword" }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await env.app.request("/api/agents/1/ports/probe", {
          method: "POST",
          headers: bobHeaders,
          body: JSON.stringify({}),
        })
      ).status
    ).toBe(403);

    // Horizontal IDOR: Bob cannot read/modify/delete Admin's monitor or agent
    expect((await env.app.request(`/api/monitors/${monitor.id}`, { headers: bobHeaders })).status).toBe(404);
    expect((await env.app.request(`/api/monitors/${monitor.id}`, { method: "DELETE", headers: bobHeaders })).status).toBe(404);
    expect((await env.app.request("/api/agents/1", { headers: bobHeaders })).status).toBe(404);
    expect((await env.app.request("/api/agents/1", { method: "DELETE", headers: bobHeaders })).status).toBe(404);
  });

  it("scans repository source files for legacy branding leaks", () => {
    const root = process.cwd();
    const targets = ["shared", "backend/src", "frontend/src", "agent"];
    const forbidden = /\b(MarSeventh|LunaProbe|sanyue-monitor|luna-agent|xugou)\b/;
    const hits: string[] = [];

    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|go|css|html|sh)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          if (forbidden.test(content)) hits.push(path.relative(root, full));
        }
      }
    };
    targets.forEach((t) => walk(path.join(root, t)));
    expect(hits).toEqual([]);
  });

  it("isolates WebSocket live viewer snapshots and broadcasts strictly per user", () => {
    const adminMessages: string[] = [];
    const bobMessages: string[] = [];
    const adminSocket: LiveSocket = { readyState: 1, send: (d) => adminMessages.push(d) };
    const bobSocket: LiveSocket = { readyState: 1, send: (d) => bobMessages.push(d) };

    const adminUser = env.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'admin'")!;
    const bobUser = env.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'bob'")!;

    env.hub.addViewer(adminSocket, adminUser.id);
    env.hub.addViewer(bobSocket, bobUser.id);

    env.hub.ingestFrame(1, adminUser.id, "audit-host", {
      ts: Date.now(),
      intervalSec: 1,
      cpuUsage: 42,
      cpuCores: 4,
      cpuModel: "Test",
      memTotal: 1000,
      memUsed: 500,
      memFree: 500,
      memUsageRate: 50,
      load1: 0.5,
      load5: 0.4,
      load15: 0.3,
      rxRate: 100,
      txRate: 50,
      disks: [],
      networks: [],
    });

    expect(adminMessages.some((m) => m.includes('"kind":"telemetry"'))).toBe(true);
    expect(bobMessages.some((m) => m.includes('"kind":"telemetry"'))).toBe(false);

    env.hub.removeViewer(adminSocket);
    env.hub.removeViewer(bobSocket);
  });
});
