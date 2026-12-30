import crypto from "node:crypto";
import { Hono } from "hono";
import {
  ATTACK_SEVERITIES,
  ATTACK_TYPES,
  securityPolicySchema,
  securityRuleInputSchema,
  type SecurityPolicy,
} from "../../../shared/contracts";
import { HIGH_RISK_PORT_TABLE } from "../../../shared/security";
import type { AppDatabase } from "../db/sqlite";
import { requireAdmin } from "../middleware/auth";
import type { AppEnv } from "../types";

export interface SecurityRuleRow {
  id: number;
  ruleKey: string;
  name: string;
  attackType: "sqli" | "xss" | "path_traversal" | "sensitive_scan" | "malicious_bot";
  severity: "low" | "medium" | "high" | "critical";
  target: "path" | "ua";
  pattern: string;
  enabled: boolean;
  isBuiltin: boolean;
  updatedAt: string;
}

export function loadSecurityPolicy(db: AppDatabase): SecurityPolicy {
  const raw = db.getSetting("security_policy");
  if (!raw) return securityPolicySchema.parse({});
  try {
    return securityPolicySchema.parse(JSON.parse(raw));
  } catch {
    return securityPolicySchema.parse({});
  }
}

export function loadSecurityRules(db: AppDatabase): SecurityRuleRow[] {
  return db
    .all<{
      id: number;
      rule_key: string;
      name: string;
      attack_type: SecurityRuleRow["attackType"];
      severity: SecurityRuleRow["severity"];
      target: SecurityRuleRow["target"];
      pattern: string;
      enabled: number;
      is_builtin: number;
      updated_at: string;
    }>("SELECT * FROM security_rules ORDER BY is_builtin DESC, id ASC")
    .map((r) => ({
      id: r.id,
      ruleKey: r.rule_key,
      name: r.name,
      attackType: r.attack_type,
      severity: r.severity,
      target: r.target,
      pattern: r.pattern,
      enabled: Boolean(r.enabled),
      isBuiltin: Boolean(r.is_builtin),
      updatedAt: r.updated_at,
    }));
}

export function loadAgentSecurityBundle(db: AppDatabase) {
  const policy = loadSecurityPolicy(db);
  const rules = loadSecurityRules(db)
    .filter((r) => r.enabled)
    .map((r) => ({
      id: r.ruleKey,
      attackType: r.attackType,
      severity: r.severity,
      target: r.target,
      pattern: r.pattern,
    }));
  return { ...policy, rules };
}

function isValidRegex(pattern: string): boolean {
  try {
    new RegExp(pattern, "i");
    return true;
  } catch {
    return false;
  }
}

export const securityRoutes = new Hono<AppEnv>();

securityRoutes.get("/summary", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const hours = Math.min(720, Math.max(1, Number(c.req.query("hours") || 24)));
  const agentId = Number(c.req.query("agentId") || 0);
  const since = new Date(Date.now() - hours * 3600_000).toISOString();

  const scopeClause = agentId > 0 ? "a.created_by = ? AND se.agent_id = ? AND se.occurred_at >= ?" : "a.created_by = ? AND se.occurred_at >= ?";
  const scopeParams = agentId > 0 ? [userId, agentId, since] : [userId, since];

  const totals = db.get<{ events: number; hits: number; criticalHigh: number; uniqueIps: number }>(
    `SELECT COUNT(*) AS events,
            COALESCE(SUM(se.hit_count), 0) AS hits,
            SUM(CASE WHEN se.severity IN ('high', 'critical') THEN 1 ELSE 0 END) AS criticalHigh,
            COUNT(DISTINCT se.source_ip) AS uniqueIps
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE ${scopeClause}`,
    ...scopeParams
  );

  const byType = db.all<{ attackType: string; count: number; hits: number }>(
    `SELECT se.attack_type AS attackType, COUNT(*) AS count, SUM(se.hit_count) AS hits
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE ${scopeClause}
     GROUP BY se.attack_type ORDER BY hits DESC`,
    ...scopeParams
  );

  const topIps = db.all<{ sourceIp: string; count: number; hits: number; topType: string; lastSeen: string }>(
    `SELECT se.source_ip AS sourceIp, COUNT(*) AS count, SUM(se.hit_count) AS hits,
            MAX(se.attack_type) AS topType, MAX(se.occurred_at) AS lastSeen
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE ${scopeClause}
     GROUP BY se.source_ip ORDER BY hits DESC LIMIT 10`,
    ...scopeParams
  );

  const portExposure = db.get<{ total: number; publicOpen: number; highRisk: number }>(
    agentId > 0
      ? `SELECT COUNT(*) AS total,
                SUM(CASE WHEN p.exposure = 'public_open' THEN 1 ELSE 0 END) AS publicOpen,
                SUM(CASE WHEN p.risk IN ('high', 'critical') THEN 1 ELSE 0 END) AS highRisk
         FROM agent_ports p INNER JOIN agents a ON a.id = p.agent_id WHERE a.created_by = ? AND p.agent_id = ?`
      : `SELECT COUNT(*) AS total,
                SUM(CASE WHEN p.exposure = 'public_open' THEN 1 ELSE 0 END) AS publicOpen,
                SUM(CASE WHEN p.risk IN ('high', 'critical') THEN 1 ELSE 0 END) AS highRisk
         FROM agent_ports p INNER JOIN agents a ON a.id = p.agent_id WHERE a.created_by = ?`,
    ...(agentId > 0 ? [userId, agentId] : [userId])
  );

  return c.json({
    success: true,
    windowHours: hours,
    totals: totals ?? { events: 0, hits: 0, criticalHigh: 0, uniqueIps: 0 },
    byType,
    topIps,
    portExposure: portExposure ?? { total: 0, publicOpen: 0, highRisk: 0 },
    policy: loadSecurityPolicy(db),
    rules: loadSecurityRules(db),
    highRiskPorts: Object.values(HIGH_RISK_PORT_TABLE),
  });
});

securityRoutes.get("/policy", (c) => {
  const db = c.get("db");
  return c.json({
    success: true,
    policy: loadSecurityPolicy(db),
    rules: loadSecurityRules(db),
  });
});

securityRoutes.put("/policy", requireAdmin, async (c) => {
  const parsed = securityPolicySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid security policy", issues: parsed.error.issues }, 400);
  c.get("db").setSetting("security_policy", JSON.stringify(parsed.data));
  return c.json({ success: true, policy: parsed.data });
});

securityRoutes.post("/rules", requireAdmin, async (c) => {
  const parsed = securityRuleInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid security rule", issues: parsed.error.issues }, 400);
  if (!isValidRegex(parsed.data.pattern)) {
    return c.json({ success: false, message: "Invalid regular expression syntax" }, 400);
  }
  const now = new Date().toISOString();
  const ruleKey = `custom-${crypto.randomBytes(4).toString("hex")}`;
  const res = c.get("db").run(
    `INSERT INTO security_rules (rule_key, name, attack_type, severity, target, pattern, enabled, is_builtin, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ruleKey,
    parsed.data.name,
    parsed.data.attackType,
    parsed.data.severity,
    parsed.data.target,
    parsed.data.pattern,
    parsed.data.enabled ? 1 : 0,
    now
  );
  return c.json({ success: true, id: Number(res.lastInsertRowid), ruleKey }, 201);
});

securityRoutes.put("/rules/:id", requireAdmin, async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = securityRuleInputSchema.partial().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid security rule update" }, 400);
  if (parsed.data.pattern !== undefined && !isValidRegex(parsed.data.pattern)) {
    return c.json({ success: false, message: "Invalid regular expression syntax" }, 400);
  }
  const db = c.get("db");
  const existing = db.get<{
    name: string;
    attack_type: string;
    severity: string;
    target: string;
    pattern: string;
    enabled: number;
  }>("SELECT * FROM security_rules WHERE id = ?", id);
  if (!existing) return c.json({ success: false, message: "Rule not found" }, 404);

  const d = parsed.data;
  db.run(
    `UPDATE security_rules SET name = ?, attack_type = ?, severity = ?, target = ?, pattern = ?, enabled = ?, updated_at = ? WHERE id = ?`,
    d.name ?? existing.name,
    d.attackType ?? existing.attack_type,
    d.severity ?? existing.severity,
    d.target ?? existing.target,
    d.pattern ?? existing.pattern,
    d.enabled !== undefined ? (d.enabled ? 1 : 0) : existing.enabled,
    new Date().toISOString(),
    id
  );
  return c.json({ success: true });
});

securityRoutes.delete("/rules/:id", requireAdmin, (c) => {
  const id = Number(c.req.param("id"));
  const res = c.get("db").run("DELETE FROM security_rules WHERE id = ? AND is_builtin = 0", id);
  if (res.changes === 0) return c.json({ success: false, message: "Rule not found or built-in rule cannot be deleted" }, 404);
  return c.json({ success: true });
});

securityRoutes.get("/events", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const attackType = c.req.query("type");
  const severity = c.req.query("severity");
  const agentId = Number(c.req.query("agentId") || 0);
  const hours = Number(c.req.query("hours") || 0);
  const sourceIp = c.req.query("ip")?.trim();
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") || 100)));

  const clauses = ["a.created_by = ?"];
  const params: Array<string | number> = [userId];

  if (hours > 0) {
    clauses.push("se.occurred_at >= ?");
    params.push(new Date(Date.now() - Math.min(720, hours) * 3600_000).toISOString());
  }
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

securityRoutes.delete("/events", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const agentId = Number(c.req.query("agentId") || 0);
  const attackType = c.req.query("type");

  const clauses = ["agent_id IN (SELECT id FROM agents WHERE created_by = ?)"];
  const params: Array<string | number> = [userId];

  if (agentId > 0) {
    clauses.push("agent_id = ?");
    params.push(agentId);
  }
  if (attackType && (ATTACK_TYPES as readonly string[]).includes(attackType)) {
    clauses.push("attack_type = ?");
    params.push(attackType);
  }

  const res = db.run(`DELETE FROM security_events WHERE ${clauses.join(" AND ")}`, ...params);
  return c.json({ success: true, deleted: Number(res.changes) });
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
