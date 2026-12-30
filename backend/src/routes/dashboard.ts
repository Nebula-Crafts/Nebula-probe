import { Hono } from "hono";
import type { AppEnv } from "../types";

export const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get("/", (c) => {
  const db = c.get("db");
  const hub = c.get("hub");
  const userId = c.get("user").id;

  const monitors = db.all<Record<string, unknown>>(
    "SELECT id, name, url, status, response_ms AS responseMs, interval_sec AS intervalSec, last_checked AS lastChecked FROM monitors WHERE created_by = ? ORDER BY sort_order ASC, id ASC",
    userId
  );

  const agents = db.all<Record<string, unknown>>(
    "SELECT id, name, status, hostname, public_ip AS publicIp, os, uptime, group_name AS groupName, geo_json, renewal_json, traffic_json, last_seen AS lastSeen FROM agents WHERE created_by = ? ORDER BY sort_order ASC, id ASC",
    userId
  ).map((a) => ({
    ...a,
    geo: a.geo_json ? JSON.parse(String(a.geo_json)) : null,
    renewal: a.renewal_json ? JSON.parse(String(a.renewal_json)) : null,
    trafficPlan: a.traffic_json ? JSON.parse(String(a.traffic_json)) : null,
    latest: hub.getLatest(Number(a.id)) ?? null,
  }));

  const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();
  const security = db.get<{ totalHits: number; criticalHigh: number; uniqueIps: number }>(
    `SELECT COALESCE(SUM(se.hit_count), 0) AS totalHits,
            SUM(CASE WHEN se.severity IN ('high', 'critical') THEN 1 ELSE 0 END) AS criticalHigh,
            COUNT(DISTINCT se.source_ip) AS uniqueIps
     FROM security_events se
     INNER JOIN agents a ON a.id = se.agent_id
     WHERE a.created_by = ? AND se.occurred_at >= ?`,
    userId,
    since24h
  );

  const ports = db.get<{ total: number; publicOpen: number; highRisk: number }>(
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
    monitors,
    agents,
    security: security ?? { totalHits: 0, criticalHigh: 0, uniqueIps: 0 },
    ports: ports ?? { total: 0, publicOpen: 0, highRisk: 0 },
  });
});
