import { Hono } from "hono";
import { ATTACK_SEVERITIES, ATTACK_TYPES } from "../../../shared/contracts";
import { HIGH_RISK_PORT_TABLE, WEB_ATTACK_RULES } from "../../../shared/security";
import type { AppEnv } from "../types";

export const securityRoutes = new Hono<AppEnv>();

securityRoutes.get("/summary", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const hours = Math.min(720, Math.max(1, Number(c.req.query("hours") || 24)));
  const since = new Date(Date.now() - hours * 3600_000).toISOString();

  const totals = db.get<{ events: number; hits: number; criticalHigh: number; uniqueIps: number }>(
    `SELECT COUNT(*) AS events,
            COALESCE(SUM(se.hit_count), 0) AS hits,
            SUM(CASE WHEN se.severity IN ('high', 'critical') THEN 1 ELSE 0 END) AS criticalHigh,
            COUNT(DISTINCT se.source_ip) AS uniqueIps
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE a.created_by = ? AND se.occurred_at >= ?`,
    userId,
    since
  );

  const byType = db.all<{ attackType: string; count: number; hits: number }>(
    `SELECT se.attack_type AS attackType, COUNT(*) AS count, SUM(se.hit_count) AS hits
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE a.created_by = ? AND se.occurred_at >= ?
     GROUP BY se.attack_type ORDER BY hits DESC`,
    userId,
    since
  );

  const topIps = db.all<{ sourceIp: string; count: number; hits: number; topType: string; lastSeen: string }>(
    `SELECT se.source_ip AS sourceIp, COUNT(*) AS count, SUM(se.hit_count) AS hits,
            MAX(se.attack_type) AS topType, MAX(se.occurred_at) AS lastSeen
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE a.created_by = ? AND se.occurred_at >= ?
     GROUP BY se.source_ip ORDER BY hits DESC LIMIT 10`,
    userId,
    since
  );

  const portExposure = db.get<{ total: number; publicOpen: number; highRisk: number }>(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN p.exposure = 'public_open' THEN 1 ELSE 0 END) AS publicOpen,
            SUM(CASE WHEN p.risk IN ('high', 'critical') THEN 1 ELSE 0 END) AS highRisk
     FROM agent_ports p
     INNER JOIN agents a ON a.id = p.agent_id
     WHERE a.created_by = ?`,
    userId
  );

  return c.json({
    success: true,
    windowHours: hours,
    totals: totals ?? { events: 0, hits: 0, criticalHigh: 0, uniqueIps: 0 },
    byType,
    topIps,
    portExposure: portExposure ?? { total: 0, publicOpen: 0, highRisk: 0 },
    rules: WEB_ATTACK_RULES.map((r) => ({ id: r.id, attackType: r.attackType, severity: r.severity, target: r.target })),
    highRiskPorts: Object.values(HIGH_RISK_PORT_TABLE),
  });
});

securityRoutes.get("/events", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const attackType = c.req.query("type");
  const severity = c.req.query("severity");
  const agentId = Number(c.req.query("agentId") || 0);
  const sourceIp = c.req.query("ip")?.trim();
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") || 100)));

  const clauses = ["a.created_by = ?"];
  const params: Array<string | number> = [userId];

  if (attackType && (ATTACK_TYPES as readonly string[]).includes(attackType)) {
    clauses.push("se.attack_type = ?");
    params.push(attackType);
  }
  if (severity && (ATTACK_SEVERITIES as readonly string[]).includes(severity)) {
    clauses.push("se.severity = ?");
    params.push(severity);
  }
  if (agentId > 0) {
    clauses.push("se.agent_id = ?");
    params.push(agentId);
  }
  if (sourceIp) {
    clauses.push("se.source_ip LIKE ?");
    params.push(`%${sourceIp}%`);
  }

  const events = db.all(
    `SELECT se.id, se.agent_id AS agentId, a.name AS agentName, se.source_ip AS sourceIp,
            se.attack_type AS attackType, se.severity, se.target_host AS targetHost, se.path,
            se.method, se.status_code AS statusCode, se.user_agent AS userAgent,
            se.rule_name AS ruleName, se.hit_count AS hitCount, se.sample, se.occurred_at AS occurredAt
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE ${clauses.join(" AND ")}
     ORDER BY se.occurred_at DESC
     LIMIT ?`,
    ...params,
    limit
  );

  return c.json({ success: true, events });
});

securityRoutes.delete("/events/:id", (c) => {
  const id = Number(c.req.param("id"));
  const res = c.get("db").run(
    `DELETE FROM security_events WHERE id = ? AND agent_id IN (SELECT id FROM agents WHERE created_by = ?)`,
    id,
    c.get("user").id
  );
  if (res.changes === 0) return c.json({ success: false, message: "Event not found" }, 404);
  return c.json({ success: true });
});
