import { Hono } from "hono";
import { z } from "zod";
import {
  agentGeoSchema,
  agentIngestPacketSchema,
  type AgentIngestPacket,
  type PortExposure,
  type PortInput,
  type SecurityEventInput,
} from "../../../shared/contracts";
import { classifyPortRisk, isPublicBindAddress } from "../../../shared/security";
import type { AppDatabase } from "../db/sqlite";
import { requireAgentAuth } from "../middleware/auth";
import { enrichAgentGeoInBackground } from "../services/geo";
import type { NotifierService } from "../services/notifier";
import type { TelemetryHub } from "../services/telemetryHub";
import { verifyAgentRegistrationToken } from "../security/tokens";
import type { AppEnv } from "../types";
import { loadAgentSecurityBundle, loadSecurityPolicy } from "./security";

const registerSchema = z.object({
  token: z.string().min(16),
  name: z.string().trim().min(1).max(100),
  hostname: z.string().max(255).default(""),
  os: z.string().max(128).default(""),
  version: z.string().max(255).default(""),
  ipAddresses: z.array(z.string()).max(32).default([]),
  publicIp: z.string().max(64).optional(),
  geo: agentGeoSchema.optional(),
  intervalSec: z.number().int().min(1).max(3600).default(1),
});

export function processAgentPacket(
  db: AppDatabase,
  hub: TelemetryHub,
  notifier: NotifierService,
  agent: { id: number; name: string; createdBy: number },
  packet: AgentIngestPacket,
  remoteIp?: string
): void {
  switch (packet.kind) {
    case "telemetry": {
      hub.ingestFrame(agent.id, agent.createdBy, agent.name, packet.frame, remoteIp);
      break;
    }
    case "ports": {
      syncAgentPorts(db, hub, notifier, agent, packet.ports);
      break;
    }
    case "security": {
      recordSecurityEvents(db, hub, notifier, agent, packet.events);
      break;
    }
  }
}

function syncAgentPorts(
  db: AppDatabase,
  hub: TelemetryHub,
  notifier: NotifierService,
  agent: { id: number; name: string; createdBy: number },
  ports: readonly PortInput[]
): void {
  const now = new Date().toISOString();
  const previous = db.all<{ port: number; protocol: string; exposure: PortExposure; external_latency_ms: number | null; external_checked_at: string | null }>(
    "SELECT port, protocol, exposure, external_latency_ms, external_checked_at FROM agent_ports WHERE agent_id = ?",
    agent.id
  );
  const prevMap = new Map(previous.map((p) => [`${p.port}/${p.protocol}`, p]));
  const currentKeys = new Set<string>();
  const addedPublic: string[] = [];
  let publicCount = 0;

  db.transaction(() => {
    for (const p of ports) {
      const key = `${p.port}/${p.protocol}`;
      currentKeys.add(key);
      const isPub = isPublicBindAddress(p.bindAddress);
      const prev = prevMap.get(key);
      const exposure: PortExposure = !isPub
        ? "local_only"
        : prev && (prev.exposure === "public_open" || prev.exposure === "public_filtered")
          ? prev.exposure
          : "unknown";
      if (isPub) publicCount++;
      if (!prev && isPub) addedPublic.push(`${p.port}/${p.protocol} (${p.processName || "unknown"})`);
      const { service, risk } = classifyPortRisk(p.port, exposure === "unknown" && isPub ? "public_open" : exposure);

      db.run(
        `INSERT INTO agent_ports
         (agent_id, port, protocol, bind_address, process_name, pid, exposure, service_name, risk, external_latency_ms, external_checked_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent_id, port, protocol) DO UPDATE SET
           bind_address = excluded.bind_address,
           process_name = excluded.process_name,
           pid = excluded.pid,
           exposure = excluded.exposure,
           service_name = excluded.service_name,
           risk = excluded.risk,
           updated_at = excluded.updated_at`,
        agent.id,
        p.port,
        p.protocol,
        p.bindAddress,
        p.processName,
        p.pid,
        exposure,
        service,
        risk,
        prev?.external_latency_ms ?? null,
        prev?.external_checked_at ?? null,
        now
      );
    }

    for (const prev of previous) {
      if (!currentKeys.has(`${prev.port}/${prev.protocol}`)) {
        db.run(
          "DELETE FROM agent_ports WHERE agent_id = ? AND port = ? AND protocol = ?",
          agent.id,
          prev.port,
          prev.protocol
        );
      }
    }
  });

  hub.broadcastToUser(agent.createdBy, { kind: "ports", agentId: agent.id, openPublicCount: publicCount });

  if (addedPublic.length > 0 && previous.length > 0) {
    const rules = notifier.resolveAgentRules(agent.createdBy, agent.id);
    if (rules?.onPortChange && rules.channels.length > 0) {
      void notifier.dispatch(agent.createdBy, "ports", agent.id, rules.channels, {
        name: agent.name,
        details: `New listening ports detected: ${addedPublic.join(", ")}`,
        time: now,
      });
    }
  }
}

function recordSecurityEvents(
  db: AppDatabase,
  hub: TelemetryHub,
  notifier: NotifierService,
  agent: { id: number; name: string; createdBy: number },
  events: readonly SecurityEventInput[]
): void {
  const policy = loadSecurityPolicy(db);
  const whitelist = new Set(policy.ipWhitelist);
  const filtered = events.filter((ev) => !whitelist.has(ev.sourceIp));
  if (filtered.length === 0) return;

  const now = new Date().toISOString();
  db.transaction(() => {
    for (const ev of filtered) {
      db.run(
        `INSERT INTO security_events
         (agent_id, source_ip, attack_type, severity, target_host, path, method, status_code, user_agent, rule_name, hit_count, sample, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        agent.id,
        ev.sourceIp,
        ev.attackType,
        ev.severity,
        ev.targetHost,
        ev.path,
        ev.method,
        ev.statusCode,
        ev.userAgent,
        ev.ruleName,
        ev.hitCount,
        ev.sample,
        ev.occurredAt ?? now
      );
    }
  });

  const latest = filtered[filtered.length - 1];
  hub.broadcastToUser(agent.createdBy, { kind: "security", agentId: agent.id, count: filtered.length, latestType: latest.attackType });

  const high = filtered.find((e) => e.severity === "high" || e.severity === "critical");
  if (high) {
    const rules = notifier.resolveAgentRules(agent.createdBy, agent.id);
    if (rules?.onSecurity && rules.channels.length > 0) {
      void notifier.dispatch(agent.createdBy, "security", agent.id, rules.channels, {
        name: agent.name,
        attack_type: high.attackType,
        severity: high.severity,
        source_ip: high.sourceIp,
        path: high.path,
        rule_name: high.ruleName,
        hit_count: high.hitCount,
        time: high.occurredAt ?? now,
      });
    }
  }
}

export const agentIngestRoutes = new Hono<AppEnv>();

agentIngestRoutes.post("/register", async (c) => {
  const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid registration payload" }, 400);

  const db = c.get("db");
  const existing = db.get<{ id: number; name: string }>("SELECT id, name FROM agents WHERE token = ?", parsed.data.token);
  const now = new Date().toISOString();
  const forwardedIp = c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() || parsed.data.publicIp || "";
  const headerCountry = (c.req.header("CF-IPCountry") || c.req.header("X-Country-Code") || "").trim().toUpperCase();
  const resolvedGeo =
    parsed.data.geo ??
    (headerCountry && /^[A-Z]{2}$/.test(headerCountry) ? { country: headerCountry, region: "", city: "" } : null);
  const geoJson = resolvedGeo ? JSON.stringify(resolvedGeo) : null;

  if (existing) {
    db.run(
      `UPDATE agents SET status = 'active', hostname = ?, os = ?, version = ?, ip_addresses_json = ?,
       public_ip = COALESCE(NULLIF(?, ''), public_ip), geo_json = COALESCE(?, geo_json), interval_sec = ?, last_seen = ?, updated_at = ?
       WHERE id = ?`,
      parsed.data.hostname,
      parsed.data.os,
      parsed.data.version,
      JSON.stringify(parsed.data.ipAddresses),
      forwardedIp,
      geoJson,
      parsed.data.intervalSec,
      now,
      now,
      existing.id
    );
    if (!geoJson && forwardedIp) {
      enrichAgentGeoInBackground(db, existing.id, forwardedIp);
    }
    return c.json({
      success: true,
      agent: { id: existing.id, name: existing.name },
      securityPolicy: loadAgentSecurityBundle(db),
    });
  }

  const check = verifyAgentRegistrationToken(parsed.data.token, c.get("config").agentSecret);
  if (!check.valid) return c.json({ success: false, message: check.reason }, 401);

  const admin = db.get<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1");
  const ownerId = admin?.id ?? 1;
  const res = db.run(
    `INSERT INTO agents
     (name, token, created_by, status, status_changed_at, hostname, ip_addresses_json, public_ip, geo_json, os, version, interval_sec, last_seen, created_at, updated_at)
     VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    parsed.data.name,
    parsed.data.token,
    ownerId,
    now,
    parsed.data.hostname,
    JSON.stringify(parsed.data.ipAddresses),
    forwardedIp,
    geoJson,
    parsed.data.os,
    parsed.data.version,
    parsed.data.intervalSec,
    now,
    now,
    now
  );

  const newId = Number(res.lastInsertRowid);
  if (!geoJson && forwardedIp) {
    enrichAgentGeoInBackground(db, newId, forwardedIp);
  }
  return c.json(
    {
      success: true,
      agent: { id: newId, name: parsed.data.name },
      securityPolicy: loadAgentSecurityBundle(db),
    },
    201
  );
});

agentIngestRoutes.get("/policy", requireAgentAuth, (c) => {
  return c.json({ success: true, securityPolicy: loadAgentSecurityBundle(c.get("db")) });
});

agentIngestRoutes.post("/ingest", requireAgentAuth, async (c) => {
  const parsed = agentIngestPacketSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ success: false, message: "Invalid ingest packet", issues: parsed.error.issues }, 400);
  }
  const remoteIp = c.req.header("X-Forwarded-For")?.split(",")[0]?.trim();
  processAgentPacket(c.get("db"), c.get("hub"), c.get("notifier"), c.get("agent"), parsed.data, remoteIp);
  return c.json({ success: true });
});
