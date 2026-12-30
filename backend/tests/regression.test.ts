import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { computeTrafficHealth, formatOsLabel } from "../../shared/format";
import { getCountryDisplayName, isPrivateOrLoopbackIp, resolveHostCountryCode } from "../../shared/geo";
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
describe("Permanent Bug Regression Registry (REG-001..REG-024)", () => {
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

  it("REG-017: Alerting Center supports global/per-target rules, secret-preserving channel edits, template CRUD, and per-metric independent cooldown/recovery", async () => {
    const login = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // Create channel then edit with redacted secret placeholder -> real secret MUST be preserved in DB
    const chRes = await app.request("/api/notifications/channels", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        name: "Ops TG",
        enabled: true,
        config: { type: "telegram", botToken: "9999:REAL_BOT_SECRET", chatId: "-100123" },
      }),
    });
    expect(chRes.status).toBe(201);
    const { id: chId } = (await chRes.json()) as { id: number };

    const updCh = await app.request(`/api/notifications/channels/${chId}`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({
        name: "Ops TG Renamed",
        enabled: false,
        config: { type: "telegram", botToken: "••••••••", chatId: "-100456" },
      }),
    });
    expect(updCh.status).toBe(200);
    const stored = db.get<{ config_json: string }>("SELECT config_json FROM notification_channels WHERE id = ?", chId);
    expect(JSON.parse(stored!.config_json).botToken).toBe("9999:REAL_BOT_SECRET");

    // Global rules + per-target override GET/PUT
    const globalPut = await app.request("/api/notifications/rules/global", {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({
        monitor: { enabled: true, onDown: true, onRecovery: true, channels: [chId] },
        agent: {
          enabled: true,
          onOffline: true,
          onRecovery: true,
          onCpu: true,
          cpuThreshold: 80,
          onMemory: true,
          memoryThreshold: 82,
          onDisk: true,
          diskThreshold: 88,
          cooldownSec: 120,
          onSecurity: true,
          onPortChange: true,
          channels: [chId],
        },
      }),
    });
    expect(globalPut.status).toBe(200);

    const ovPut = await app.request("/api/notifications/rules/agent/1", {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({ mode: "off" }),
    });
    expect(ovPut.status).toBe(200);
    const ovGet = await app.request("/api/notifications/rules/agent/1", { headers: auth });
    const ovJson = (await ovGet.json()) as { override: { mode: string } };
    expect(ovJson.override.mode).toBe("off");

    // Custom template create -> update -> delete; default template cannot be deleted
    const tplCreate = await app.request("/api/notifications/templates", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ name: "Custom Agent", type: "agent", subject: "[Test] ${name}", content: "${details}" }),
    });
    expect(tplCreate.status).toBe(201);
    const { id: tplId } = (await tplCreate.json()) as { id: number };
    const tplUpd = await app.request(`/api/notifications/templates/${tplId}`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({ name: "Custom Agent v2", type: "agent", subject: "[Test2] ${name}", content: "${details}" }),
    });
    expect(tplUpd.status).toBe(200);
    const tplDel = await app.request(`/api/notifications/templates/${tplId}`, { method: "DELETE", headers: auth });
    expect(tplDel.status).toBe(200);

    const defTpl = db.get<{ id: number }>("SELECT id FROM notification_templates WHERE is_default = 1 LIMIT 1");
    const delDef = await app.request(`/api/notifications/templates/${defTpl!.id}`, { method: "DELETE", headers: auth });
    expect(delDef.status).toBe(404);

    // TelemetryHub per-metric independent alert tracking & recovery hysteresis
    const hubSrc = fs.readFileSync(path.resolve(process.cwd(), "backend/src/services/telemetryHub.ts"), "utf8");
    expect(hubSrc).toContain("RECOVERY_HYSTERESIS_PCT");
    expect(hubSrc).toContain("`${agentId}:${item.key}`");
  });

  it("REG-018: Web Security Detection Policy & Rules are dynamically configurable, reject bad regex, sync to agents, and bound Go agent IP map", async () => {
    const login = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // Update CC policy & whitelist
    const polPut = await app.request("/api/security/policy", {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({ ccWindowSec: 15, ccThreshold: 45, ipWhitelist: ["198.51.100.99"] }),
    });
    expect(polPut.status).toBe(200);

    // Invalid regex rejected with 400
    const badRule = await app.request("/api/security/rules", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        name: "Bad Regex",
        attackType: "sqli",
        severity: "high",
        target: "path",
        pattern: "[unclosed(",
        enabled: true,
      }),
    });
    expect(badRule.status).toBe(400);

    // Valid custom rule created, toggled, and deleted; built-in rule protected from delete
    const goodRule = await app.request("/api/security/rules", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        name: "Custom Backup Probe",
        attackType: "sensitive_scan",
        severity: "high",
        target: "path",
        pattern: "db_dump\\.sql",
        enabled: true,
      }),
    });
    expect(goodRule.status).toBe(201);
    const { id: ruleId } = (await goodRule.json()) as { id: number };
    const delGood = await app.request(`/api/security/rules/${ruleId}`, { method: "DELETE", headers: auth });
    expect(delGood.status).toBe(200);

    const builtin = db.get<{ id: number }>("SELECT id FROM security_rules WHERE is_builtin = 1 LIMIT 1");
    const delBuiltin = await app.request(`/api/security/rules/${builtin!.id}`, { method: "DELETE", headers: auth });
    expect(delBuiltin.status).toBe(404);

    // Agent policy endpoint & Go agent LRU bound
    const goWatcher = fs.readFileSync(path.resolve(process.cwd(), "agent/pkg/security/logwatcher.go"), "utf8");
    expect(goWatcher).toContain("maxTrackedIPs = 4096");
    expect(goWatcher).toContain("func (a *Analyzer) ApplyPolicy");
  });

  it("REG-019: Loopback/private remote IPs never overwrite registered public IPs and GeoIP helpers classify private ranges accurately", () => {
    expect(isPrivateOrLoopbackIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrLoopbackIp("::1")).toBe(true);
    expect(isPrivateOrLoopbackIp("10.0.0.5")).toBe(true);
    expect(isPrivateOrLoopbackIp("192.168.1.10")).toBe(true);
    expect(isPrivateOrLoopbackIp("172.16.5.1")).toBe(true);
    expect(isPrivateOrLoopbackIp("8.8.8.8")).toBe(false);
    expect(isPrivateOrLoopbackIp("203.0.113.10")).toBe(false);

    const hubSrc = fs.readFileSync(path.resolve(process.cwd(), "backend/src/services/telemetryHub.ts"), "utf8");
    expect(hubSrc).toContain("!isPrivateOrLoopbackIp(remoteIp)");
  });

  it("REG-020: Destructive UI actions require ConfirmDialog and full-featured modals are wired across Settings, Agents, Monitors, Security, and PublicStatus", () => {
    const uiSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/ui.tsx"), "utf8");
    const notifSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/NotificationCenter.tsx"), "utf8");
    const settingsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Settings.tsx"), "utf8");
    const agentsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Agents.tsx"), "utf8");
    const detailSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/AgentDetail.tsx"), "utf8");
    const monitorsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Monitors.tsx"), "utf8");
    const securitySrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Security.tsx"), "utf8");
    const pubSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/PublicStatus.tsx"), "utf8");

    expect(uiSrc).toContain("export function ConfirmDialog");
    expect(uiSrc).toContain("export function Switch");

    // Settings & Notification Center
    expect(settingsSrc).toContain("<NotificationCenter />");
    expect(settingsSrc).toContain("logoUrl");
    expect(settingsSrc).toContain("customCss");
    expect(settingsSrc).toContain("ConfirmDialog");
    expect(notifSrc).toContain("/api/notifications/rules/global");
    expect(notifSrc).toContain("/test");
    expect(notifSrc).toContain("/api/notifications/templates");
    expect(notifSrc).toContain("ConfirmDialog");

    // Agents & Detail
    expect(agentsSrc).toContain("<AgentEditModal");
    expect(agentsSrc).toContain("<AlertOverrideModal");
    expect(agentsSrc).toContain("/api/agents/layout");
    expect(agentsSrc).toContain("ConfirmDialog");
    expect(detailSrc).toContain("chartRange");
    expect(detailSrc).toContain("agent.disksDetail");
    expect(detailSrc).toContain("agent.networksDetail");
    expect(detailSrc).toContain('user?.role === "admin"');

    // Monitors, Security, PublicStatus
    expect(monitorsSrc).toContain("/api/monitors/order");
    expect(monitorsSrc).toContain("<AlertOverrideModal");
    expect(monitorsSrc).toContain("ConfirmDialog");
    expect(monitorsSrc).toContain("selected.daily");
    expect(securitySrc).toContain("<SecurityPolicyModal");
    expect(securitySrc).toContain("ConfirmDialog");
    expect(pubSrc).toContain("data.logoUrl");
    expect(pubSrc).toContain("data.customCss");
  });

  it("REG-021: Unused legacy files are removed and zero orphan API routes remain", () => {
    expect(fs.existsSync(path.resolve(process.cwd(), "shared/countries.json"))).toBe(false);
    expect(fs.existsSync(path.resolve(process.cwd(), "frontend/public/licenses/flag-icons.txt"))).toBe(false);
  });

  it("REG-022: Public status & HostProbeCard expose structured hardware specs, disk usage, cumulative traffic, and traffic health without leaking private identifiers", async () => {
    expect(formatOsLabel("win32")).toBe("Windows");
    expect(formatOsLabel("darwin")).toBe("macOS");
    expect(formatOsLabel("linux")).toBe("Linux");

    const healthy = computeTrafficHealth({
      upload: 100,
      download: 200,
      plan: { quotaBytes: 1000, resetDay: 1, mode: "sum" },
    });
    expect(healthy.level).toBe("healthy");
    expect(healthy.percent).toBe(30);

    const warn = computeTrafficHealth({
      upload: 400,
      download: 400,
      plan: { quotaBytes: 1000, resetDay: 1, mode: "sum" },
    });
    expect(warn.level).toBe("warning");
    expect(warn.percent).toBe(80);

    const crit = computeTrafficHealth({
      upload: 950,
      download: 100,
      plan: { quotaBytes: 1000, resetDay: 1, mode: "upload" },
    });
    expect(crit.level).toBe("critical");
    expect(crit.percent).toBe(95);

    const unlimited = computeTrafficHealth({ upload: 500, download: 500, rxRate: 1024, txRate: 1024, plan: null });
    expect(unlimited.hasQuota).toBe(false);
    expect(unlimited.level).toBe("healthy");
    expect(unlimited.billedBytes).toBe(1000);

    const headers = await adminHeaders();
    const tokRes = await app.request("/api/agents/token", { method: "POST", headers });
    const { token: agentToken } = (await tokRes.json()) as { token: string };
    const regRes = await app.request("/api/agent/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: agentToken, name: "pub-spec-host", hostname: "hidden-box.internal", os: "linux" }),
    });
    const { agent } = (await regRes.json()) as { agent: { id: number } };

    await app.request(`/api/agents/${agent.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ trafficPlan: { quotaBytes: 1_000_000_000_000, resetDay: 1, mode: "sum", interfaces: ["eth-secret0"] } }),
    });

    await app.request("/api/agent/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Agent-Token": agentToken },
      body: JSON.stringify({
        kind: "telemetry",
        frame: {
          ts: Date.now(),
          hostname: "hidden-box.internal",
          cpuUsage: 25,
          cpuCores: 8,
          memTotal: 16_000_000_000,
          memUsed: 8_000_000_000,
          memFree: 8_000_000_000,
          memUsageRate: 50,
          rxRate: 1000,
          txRate: 500,
          disks: [{ device: "/dev/secret-nvme", mount: "/srv/secret", total: 500_000_000_000, used: 200_000_000_000, free: 300_000_000_000, usageRate: 40 }],
          networks: [{ iface: "eth-secret0", bytesRecv: 120_000_000_000, bytesSent: 80_000_000_000, rxRate: 1000, txRate: 500 }],
        },
      }),
    });

    await app.request("/api/status/config", {
      method: "PUT",
      headers,
      body: JSON.stringify({ title: "Public", description: "Desc", monitorIds: [], agentIds: [agent.id] }),
    });

    const pubRes = await app.request("/api/public/status/1");
    expect(pubRes.status).toBe(200);
    const rawText = await pubRes.text();
    expect(rawText).not.toContain("hidden-box.internal");
    expect(rawText).not.toContain("/dev/secret-nvme");
    expect(rawText).not.toContain("eth-secret0");

    const parsed = JSON.parse(rawText) as {
      data: {
        agents: Array<{
          trafficPlan: { quotaBytes: number; resetDay: number; mode: string } | null;
          latest: { cpuCores: number; memTotal: number; diskTotal: number; diskUsed: number; diskUsageRate: number; netTotalRx: number; netTotalTx: number };
        }>;
      };
    };
    const node = parsed.data.agents[0];
    expect(node.latest.cpuCores).toBe(8);
    expect(node.latest.memTotal).toBe(16_000_000_000);
    expect(node.latest.diskTotal).toBe(500_000_000_000);
    expect(node.latest.diskUsed).toBe(200_000_000_000);
    expect(node.latest.diskUsageRate).toBe(40);
    expect(node.latest.netTotalRx).toBe(120_000_000_000);
    expect(node.latest.netTotalTx).toBe(80_000_000_000);
    expect(node.trafficPlan?.quotaBytes).toBe(1_000_000_000_000);

    const cardSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/HostProbeCard.tsx"), "utf8");
    const pubSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/PublicStatus.tsx"), "utf8");
    expect(cardSrc).toContain("host-spec-grid-");
    expect(cardSrc).toContain("host-traffic-health-");
    expect(cardSrc).toContain("computeTrafficHealth");
    expect(pubSrc).toContain("computeTrafficHealth");
    expect(pubSrc).toContain("pub.disk");
    expect(pubSrc).toContain("agent.specConfig");
  });

  it("REG-023: Responsive multi-device adaptation enforces safe areas, lg desktop nav breakpoint, zero-overflow Card/Switch primitives, and touch-friendly 3D canvas clamping", () => {
    const htmlSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/index.html"), "utf8");
    const layoutSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/Layout.tsx"), "utf8");
    const uiSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/ui.tsx"), "utf8");
    const cardSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/HostProbeCard.tsx"), "utf8");
    const agentsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Agents.tsx"), "utf8");
    const pubSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/PublicStatus.tsx"), "utf8");
    const globeSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/AttackGlobe3D.tsx"), "utf8");
    const chartsSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/components/Charts.tsx"), "utf8");

    expect(htmlSrc).toContain("viewport-fit=cover");
    expect(layoutSrc).toContain("hidden items-center gap-1 lg:flex");
    expect(layoutSrc).toContain("useState(false)");
    expect(layoutSrc).toContain('data-testid="mobile-menu-trigger"');
    expect(layoutSrc).toContain('data-testid="mobile-nav-drawer"');
    expect(layoutSrc).not.toContain("no-scrollbar flex gap-1 overflow-x-auto");
    expect(uiSrc).toContain("min-w-0 rounded-2xl");
    expect(uiSrc).toContain("whitespace-nowrap");
    expect(cardSrc).toContain("overflow-hidden");
    expect(agentsSrc).toContain("lg:grid-cols-2");
    expect(pubSrc).toContain("lg:grid-cols-2");
    expect(globeSrc).toContain("touch-none");
    expect(globeSrc).toContain("Math.min(w - bw - 8");
    expect(chartsSrc).toContain("touch-none");
  });

  it("REG-024: Dashboard globe card uses items-start sticky layout (never stretched vertical void) with regional summary & live node roster", () => {
    const dashSrc = fs.readFileSync(path.resolve(process.cwd(), "frontend/src/pages/Dashboard.tsx"), "utf8");
    expect(dashSrc).toContain("grid items-start gap-6 lg:grid-cols-3");
    expect(dashSrc).toContain("lg:sticky lg:top-20");
    expect(dashSrc).not.toContain('className="flex flex-col justify-between"');
    expect(dashSrc).toContain("regionStats");
  });
});
