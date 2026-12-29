import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { getCountryDisplayName, resolveHostCountryCode } from "../../shared/geo";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/sqlite";
import { NotifierService } from "../src/services/notifier";
import { ProbeScheduler } from "../src/services/probeScheduler";
import { TelemetryHub } from "../src/services/telemetryHub";

/**
 * Permanent Bug Regression Registry.
 * Every bug discovered and fixed in Nebula-probe MUST receive a sequential REG-NNN test here.
 */
describe("Permanent Bug Regression Registry (REG-001..REG-016)", () => {
  const config = loadConfig({
    dbPath: ":memory:",
    jwtSecret: "5".repeat(64),
    agentSecret: "6".repeat(64),
    staticDir: path.resolve(process.cwd(), "frontend/dist"),
  });
  const db = new AppDatabase(":memory:");
  const notifier = new NotifierService(db);
  const hub = new TelemetryHub(db, notifier);
  const scheduler = new ProbeScheduler(db, hub, notifier, 20, 1000);
  const app = createApp({ config, db, hub, notifier, scheduler });

  afterAll(() => {
    db.close();
  });

  async function adminHeaders() {
    const loginRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  }

  it("REG-001: static file handler blocks path traversal (encoded & nested ../) and never escapes staticDir", async () => {
    const probes = [
      "/../../package.json",
      "/%2e%2e/%2e%2e/package.json",
      "/assets/../../../package.json",
      "/..%5c..%5cpackage.json",
    ];
    for (const url of probes) {
      const res = await app.request(url);
      const body = await res.text();
      expect(body).not.toContain('"nebula-probe"');
      expect(body).not.toContain('"devDependencies"');
    }
  });

  it("REG-002: GET /api/notifications redacts sensitive channel credentials (apiKey, botToken, secret)", async () => {
    const headers = await adminHeaders();
    const secretToken = "123456:SUPER_SECRET_TELEGRAM_BOT_TOKEN";
    const createRes = await app.request("/api/notifications/channels", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Ops TG",
        enabled: true,
        config: { type: "telegram", botToken: secretToken, chatId: "-100123456" },
      }),
    });
    expect(createRes.status).toBe(201);

    const listRes = await app.request("/api/notifications", { headers });
    expect(listRes.status).toBe(200);
    const text = await listRes.text();
    expect(text).not.toContain(secretToken);
  });

  it("REG-003: public status endpoints strip internal hostnames, LAN ipAddresses, disks, and geo.ip", async () => {
    const headers = await adminHeaders();
    const tokRes = await app.request("/api/agents/token", { method: "POST", headers });
    const { token: agentToken } = (await tokRes.json()) as { token: string };

    const regRes = await app.request("/api/agent/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: agentToken,
        name: "pub-node",
        hostname: "secret-internal-hostname.corp",
        os: "linux",
        ipAddresses: ["10.99.88.77"],
        publicIp: "203.0.113.99",
      }),
    });
    const { agent } = (await regRes.json()) as { agent: { id: number } };

    await app.request(`/api/agents/${agent.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ geo: { country: "CN", city: "Shanghai", ip: "203.0.113.99" } }),
    });

    await app.request("/api/agent/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Agent-Token": agentToken },
      body: JSON.stringify({
        kind: "telemetry",
        frame: {
          ts: Date.now(),
          hostname: "secret-internal-hostname.corp",
          ipAddresses: ["10.99.88.77"],
          cpuUsage: 12,
          cpuCores: 4,
          memTotal: 1000,
          memUsed: 400,
          memFree: 600,
          memUsageRate: 40,
          disks: [{ device: "/dev/secret-vol", mount: "/var/private", total: 100, used: 20, free: 80, usageRate: 20 }],
        },
      }),
    });

    await app.request("/api/status/config", {
      method: "PUT",
      headers,
      body: JSON.stringify({ title: "Public", description: "Desc", monitorIds: [], agentIds: [agent.id] }),
    });

    const pubStatus = await app.request("/api/public/status/1");
    expect(pubStatus.status).toBe(200);
    const statusText = await pubStatus.text();
    expect(statusText).not.toContain("secret-internal-hostname.corp");
    expect(statusText).not.toContain("10.99.88.77");
    expect(statusText).not.toContain("203.0.113.99");
    expect(statusText).not.toContain("/dev/secret-vol");

    const pubMetrics = await app.request(`/api/public/agents/${agent.id}/metrics`);
    expect(pubMetrics.status).toBe(200);
    const metricsText = await pubMetrics.text();
    expect(metricsText).not.toContain("secret-internal-hostname.corp");
    expect(metricsText).not.toContain("10.99.88.77");
    expect(metricsText).not.toContain("/dev/secret-vol");
  });

  it("REG-004: HTTP responses include baseline security headers (nosniff, DENY, same-origin)", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
  });

  it("REG-007: backup restore rejects snapshots missing an admin user to prevent permanent lockout", async () => {
    const headers = await adminHeaders();
    const res = await app.request("/api/backups/restore", {
      method: "POST",
      headers,
      body: JSON.stringify({
        password: "admin123",
        confirm: "REPLACE",
        snapshot: {
          version: 2,
          mode: "compact",
          createdAt: new Date().toISOString(),
          tables: { users: [] },
        },
      }),
    });
    expect(res.status).toBe(400);
    // Admin account must remain intact
    const me = await app.request("/api/auth/me", { headers });
    expect(me.status).toBe(200);
  });

  it("REG-009: Badge and Button primitives enforce whitespace-nowrap to prevent mobile pill/button wrapping", () => {
    const uiSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/ui.tsx"), "utf8");
    const buttonBlock = uiSrc.slice(uiSrc.indexOf("export function Button"), uiSrc.indexOf("export function Input"));
    const badgeBlock = uiSrc.slice(uiSrc.indexOf("export function Badge"), uiSrc.indexOf("export function StatCard"));
    expect(buttonBlock).toContain("whitespace-nowrap");
    expect(badgeBlock).toContain("whitespace-nowrap");
  });

  it("REG-010: Security page enforces 3/4 3D Canvas threat map + 1/4 scrollable sidebar layout", () => {
    const secSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Security.tsx"), "utf8");
    const globeSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/AttackGlobe3D.tsx"), "utf8");
    expect(secSrc).toContain("lg:grid-cols-12");
    expect(secSrc).toContain("lg:col-span-9");
    expect(secSrc).toContain("lg:col-span-3");
    expect(secSrc).toContain("lg:overflow-y-auto");
    expect(secSrc).toContain("<AttackGlobe3D");
    expect(globeSrc).toContain("<canvas");
    expect(globeSrc).toContain("interpolateArc");
  });

  it("REG-011: Design System 2.0 enforces custom Select (no native <select>), Escape-dismissible Modal, 3D label avoidance, and PublicStatus RingGauge", () => {
    const pagesDir = path.resolve(process.cwd(), "frontend/src/pages");
    for (const file of fs.readdirSync(pagesDir)) {
      if (!file.endsWith(".tsx")) continue;
      const src = fs.readFileSync(path.join(pagesDir, file), "utf8");
      expect(src).not.toMatch(/<select[\s>]/);
    }
    const uiSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/ui.tsx"), "utf8");
    expect(uiSrc).not.toMatch(/<select[\s>]/);
    const globeSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/AttackGlobe3D.tsx"), "utf8");
    const pubSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/PublicStatus.tsx"), "utf8");
    expect(uiSrc).toContain('role="listbox"');
    expect(uiSrc).toContain('e.key === "Escape"');
    expect(globeSrc).toContain("placedBoxes");
    expect(globeSrc).toContain("createLinearGradient");
    expect(pubSrc).toContain("<RingGauge");
  });

  it("REG-012: Select dropdown renders via createPortal into document.body so modals never clip options", () => {
    const uiSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/ui.tsx"), "utf8");
    expect(uiSrc).toContain("createPortal");
    expect(uiSrc).toContain("document.body");
  });

  it("REG-013: all frontend pages map UI labels through i18n with zero hardcoded English panel headings", () => {
    const forbidden = [
      "All Systems Operational",
      "Configured Channels",
      "Add Notification Channel",
      "Published Monitors",
      "Users & Registration",
      "Change Password",
      "Sub-ms high-concurrency probe",
      "Infrastructure Nodes",
      "All Types",
      "All Levels",
    ];
    const pagesDir = path.resolve(process.cwd(), "frontend/src/pages");
    for (const file of fs.readdirSync(pagesDir)) {
      if (!file.endsWith(".tsx")) continue;
      const src = fs.readFileSync(path.join(pagesDir, file), "utf8");
      for (const phrase of forbidden) {
        expect(src, `${file} leaked hardcoded English "${phrase}"`).not.toContain(phrase);
      }
    }
    const i18nSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/lib/i18n.ts"), "utf8");
    expect(i18nSrc).toContain('"status.active": "在线"');
    expect(i18nSrc).toContain('"sev.critical": "严重"');
    expect(i18nSrc).toContain('"pub.allUp": "全部系统运行正常"');
  });

  it("REG-014: SparklineChart enforces strict h-full overflow-hidden containment (no SVG bleed over CPU MetricBar) and HostProbeCard isolates waveform well", () => {
    const chartsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/Charts.tsx"), "utf8");
    const cardSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/HostProbeCard.tsx"), "utf8");
    const agentsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Agents.tsx"), "utf8");
    const dashSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Dashboard.tsx"), "utf8");

    expect(chartsSrc).toContain("relative h-full w-full overflow-hidden");
    expect(chartsSrc).not.toContain("overflow-visible");
    expect(chartsSrc).toContain("useId()");
    expect(cardSrc).toContain('showValue={false}');
    expect(cardSrc).toContain('data-testid={`host-wave-box-${host.id}`}');
    expect(cardSrc).toContain('data-testid={`host-metrics-box-${host.id}`}');
    expect(agentsSrc).toContain("<HostProbeCard");
    expect(dashSrc).toContain("<HostProbeCard");
  });

  it("REG-015: Both Dashboard EarthGlobe and 3D Threat Map render smooth vector TopoJSON countries with solid international borders (zero pixel/dot land) and auto-center on pins", () => {
    const rendererSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/lib/globeRenderer.ts"), "utf8");
    const chartsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/Charts.tsx"), "utf8");
    const globeSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/AttackGlobe3D.tsx"), "utf8");

    expect(rendererSrc).toContain("world-atlas/countries-110m.json");
    expect(rendererSrc).toContain("geoOrthographic");
    expect(rendererSrc).toContain("COUNTRY_BORDERS");
    expect(rendererSrc).toContain("setLineDash([])");
    expect(rendererSrc).not.toContain("landBands");
    expect(rendererSrc).not.toContain("fillRect");
    expect(chartsSrc).toContain("drawShadedGlobe");
    expect(chartsSrc).toContain("centerCameraOnPins");
    expect(globeSrc).toContain("drawShadedGlobe");
    expect(globeSrc).toContain("centerCameraOnPins");
  });

  it("REG-016: Host probe components display inline SVG country flags right before the IP without external CDN dependencies", () => {
    expect(resolveHostCountryCode({ country: "cn" }, "node-1")).toBe("CN");
    expect(resolveHostCountryCode({ country: "uk" }, "node-2")).toBe("GB");
    expect(resolveHostCountryCode(null, "tokyo-prod-01")).toBe("JP");
    expect(resolveHostCountryCode(null, "shanghai-edge-01")).toBe("CN");
    expect(resolveHostCountryCode({ city: "Frankfurt" }, "eu-01")).toBe("DE");
    expect(resolveHostCountryCode(null, "unknown-box-99")).toBe("");
    expect(getCountryDisplayName("CN", "zh")).toBe("中国");
    expect(getCountryDisplayName("JP", "zh")).toBe("日本");

    const flagSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/CountryFlag.tsx"), "utf8");
    const cardSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/HostProbeCard.tsx"), "utf8");
    const detailSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/AgentDetail.tsx"), "utf8");
    const publicSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/PublicStatus.tsx"), "utf8");

    expect(flagSrc).toContain('viewBox="0 0 24 16"');
    expect(flagSrc).toContain("data-country-flag=");
    expect(flagSrc).not.toMatch(/flagcdn|cdn\.jsdelivr|unpkg\.com/i);

    const flagIdx = cardSrc.indexOf("<CountryFlag");
    const ipIdx = cardSrc.indexOf("{displayIp}");
    expect(flagIdx).toBeGreaterThan(-1);
    expect(ipIdx).toBeGreaterThan(flagIdx);
    expect(detailSrc).toContain("<CountryFlag");
    expect(publicSrc).toContain("<CountryFlag");
  });
});
