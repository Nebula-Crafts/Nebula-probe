import { Hono } from "hono";
import { z } from "zod";
import { agentGeoSchema, renewalSchema, trafficPlanSchema } from "../../../shared/contracts";
import { extendMonths } from "../../../shared/format";
import { requireAdmin } from "../middleware/auth";
import { generateAgentRegistrationToken } from "../security/tokens";
import { runExternalPortAudit } from "../services/portProbe";
import type { AppEnv } from "../types";

const updateAgentSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  groupName: z.string().max(50).nullable().optional(),
  remark: z.string().max(500).optional(),
  publicIp: z.string().max(64).optional(),
  geo: agentGeoSchema.nullable().optional(),
  renewal: renewalSchema.nullable().optional(),
  trafficPlan: trafficPlanSchema.nullable().optional(),
});

const layoutSchema = z.object({
  items: z.array(
    z.object({
      id: z.number().int().positive(),
      groupName: z.string().max(50).nullable(),
      sortOrder: z.number().int().nonnegative(),
    })
  ),
});

const portAuditSchema = z.object({
  targetHost: z.string().min(1).max(128).optional(),
  extraPorts: z.array(z.number().int().min(1).max(65535)).max(64).default([]),
});

export const agentRoutes = new Hono<AppEnv>();

function serializeAgent(row: Record<string, unknown>, live?: unknown, portSummary?: { total: number; publicOpen: number; highRisk: number }) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    hostname: row.hostname,
    ipAddresses: JSON.parse(String(row.ip_addresses_json || "[]")),
    publicIp: row.public_ip,
    os: row.os,
    version: row.version,
    intervalSec: row.interval_sec,
    bootTime: row.boot_time,
    uptime: row.uptime,
    groupName: row.group_name,
    sortOrder: row.sort_order,
    remark: row.remark,
    geo: row.geo_json ? JSON.parse(String(row.geo_json)) : null,
    renewal: row.renewal_json ? JSON.parse(String(row.renewal_json)) : null,
    trafficPlan: row.traffic_json ? JSON.parse(String(row.traffic_json)) : null,
    lastSeen: row.last_seen,
    createdAt: row.created_at,
    latest: live ?? null,
    portSummary: portSummary ?? { total: 0, publicOpen: 0, highRisk: 0 },
  };
}

agentRoutes.get("/", (c) => {
  const db = c.get("db");
  const hub = c.get("hub");
  const rows = db.all<Record<string, unknown>>(
    "SELECT * FROM agents WHERE created_by = ? ORDER BY sort_order ASC, id ASC",
    c.get("user").id
  );
  const summaries = db.all<{ agent_id: number; total: number; public_open: number; high_risk: number }>(
    `SELECT agent_id, COUNT(*) AS total,
       SUM(CASE WHEN exposure = 'public_open' THEN 1 ELSE 0 END) AS public_open,
       SUM(CASE WHEN risk IN ('high', 'critical') THEN 1 ELSE 0 END) AS high_risk
     FROM agent_ports GROUP BY agent_id`
  );
  const sumMap = new Map(summaries.map((s) => [s.agent_id, { total: s.total, publicOpen: s.public_open, highRisk: s.high_risk }]));

  return c.json({
    success: true,
    agents: rows.map((r) => serializeAgent(r, hub.getLatest(Number(r.id)), sumMap.get(Number(r.id)))),
  });
});

agentRoutes.post("/token", (c) => {
  const token = generateAgentRegistrationToken(c.get("config").agentSecret);
  return c.json({ success: true, token });
});

agentRoutes.put("/layout", async (c) => {
  const parsed = layoutSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid layout payload" }, 400);

  const db = c.get("db");
  const userId = c.get("user").id;
  db.transaction(() => {
    for (const item of parsed.data.items) {
      db.run(
        "UPDATE agents SET group_name = ?, sort_order = ?, updated_at = ? WHERE id = ? AND created_by = ?",
        item.groupName?.trim() || null,
        item.sortOrder,
        new Date().toISOString(),
        item.id,
        userId
      );
    }
  });
  return c.json({ success: true });
});

agentRoutes.get("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const db = c.get("db");
  const row = db.get<Record<string, unknown>>("SELECT * FROM agents WHERE id = ? AND created_by = ?", id, c.get("user").id);
  if (!row) return c.json({ success: false, message: "Agent not found" }, 404);

  const live = c.get("hub").getLiveSeries(id, 300);
  const history = db.all(
    `SELECT recorded_at AS recordedAt, cpu_usage AS cpuUsage, mem_usage_rate AS memUsageRate,
            load_1 AS load1, rx_rate AS rxRate, tx_rate AS txRate
     FROM agent_metrics_24h WHERE agent_id = ? ORDER BY recorded_at DESC LIMIT 240`,
    id
  );
  const ports = db.all(
    `SELECT port, protocol, bind_address AS bindAddress, process_name AS processName, pid,
            exposure, service_name AS serviceName, risk, external_latency_ms AS externalLatencyMs,
            external_checked_at AS externalCheckedAt, updated_at AS updatedAt
     FROM agent_ports WHERE agent_id = ? ORDER BY
       CASE risk WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, port ASC`,
    id
  );

  return c.json({
    success: true,
    agent: serializeAgent(row, live[live.length - 1]),
    live,
    history: history.reverse(),
    ports,
  });
});

agentRoutes.put("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = updateAgentSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid agent update" }, 400);

  const db = c.get("db");
  const existing = db.get<{
    name: string; group_name: string | null; remark: string; public_ip: string;
    geo_json: string | null; renewal_json: string | null; traffic_json: string | null;
  }>("SELECT * FROM agents WHERE id = ? AND created_by = ?", id, c.get("user").id);
  if (!existing) return c.json({ success: false, message: "Agent not found" }, 404);

  const d = parsed.data;
  db.run(
    `UPDATE agents SET
       name = ?, group_name = ?, remark = ?, public_ip = ?,
       geo_json = ?, renewal_json = ?, traffic_json = ?, updated_at = ?
     WHERE id = ?`,
    d.name ?? existing.name,
    d.groupName !== undefined ? d.groupName : existing.group_name,
    d.remark ?? existing.remark,
    d.publicIp ?? existing.public_ip,
    d.geo !== undefined ? (d.geo ? JSON.stringify(d.geo) : null) : existing.geo_json,
    d.renewal !== undefined ? (d.renewal ? JSON.stringify(d.renewal) : null) : existing.renewal_json,
    d.trafficPlan !== undefined ? (d.trafficPlan ? JSON.stringify(d.trafficPlan) : null) : existing.traffic_json,
    new Date().toISOString(),
    id
  );

  const updated = db.get<Record<string, unknown>>("SELECT * FROM agents WHERE id = ?", id);
  return c.json({ success: true, agent: updated ? serializeAgent(updated) : null });
});

agentRoutes.put("/:id/renewal/extend", (c) => {
  const id = Number(c.req.param("id"));
  const db = c.get("db");
  const row = db.get<{ renewal_json: string | null }>("SELECT renewal_json FROM agents WHERE id = ? AND created_by = ?", id, c.get("user").id);
  if (!row?.renewal_json) return c.json({ success: false, message: "No renewal schedule configured" }, 404);
  const renewal = JSON.parse(row.renewal_json) as { due: string | null; months: number | null };
  if (!renewal.due || !renewal.months) return c.json({ success: false, message: "Incomplete renewal fields" }, 400);

  const nextDue = extendMonths(renewal.due, renewal.months);
  db.run(
    "UPDATE agents SET renewal_json = ?, updated_at = ? WHERE id = ?",
    JSON.stringify({ ...renewal, due: nextDue }),
    new Date().toISOString(),
    id
  );
  return c.json({ success: true, due: nextDue });
});

agentRoutes.post("/:id/ports/probe", requireAdmin, async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = portAuditSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ success: false, message: "Invalid port probe payload" }, 400);

  const db = c.get("db");
  const agent = db.get<{ id: number; public_ip: string; ip_addresses_json: string }>(
    "SELECT id, public_ip, ip_addresses_json FROM agents WHERE id = ? AND created_by = ?",
    id,
    c.get("user").id
  );
  if (!agent) return c.json({ success: false, message: "Agent not found" }, 404);

  const ips = JSON.parse(agent.ip_addresses_json || "[]") as string[];
  const target = parsed.data.targetHost || agent.public_ip || ips[0];
  if (!target) return c.json({ success: false, message: "Agent has no reachable IP address" }, 400);

  const result = await runExternalPortAudit(db, id, target, parsed.data.extraPorts);
  const ports = db.all(
    `SELECT port, protocol, bind_address AS bindAddress, process_name AS processName, pid,
            exposure, service_name AS serviceName, risk, external_latency_ms AS externalLatencyMs,
            external_checked_at AS externalCheckedAt
     FROM agent_ports WHERE agent_id = ? ORDER BY port ASC`,
    id
  );
  c.get("hub").broadcastToUser(c.get("user").id, { kind: "ports", agentId: id, openPublicCount: result.publicOpen });
  return c.json({ success: true, target, ...result, ports });
});

agentRoutes.delete("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const res = c.get("db").run("DELETE FROM agents WHERE id = ? AND created_by = ?", id, c.get("user").id);
  if (res.changes === 0) return c.json({ success: false, message: "Agent not found" }, 404);
  c.get("hub").evictAgent(id);
  return c.json({ success: true });
});
