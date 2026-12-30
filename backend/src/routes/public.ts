import { Hono } from "hono";
import type { TelemetryFrame, TrafficMode } from "../../../shared/contracts";
import { computeDiskSummary, computeNetworkTotals } from "../../../shared/format";
import type { AppEnv } from "../types";

function projectPublicTelemetry(frame: TelemetryFrame) {
  const disk = computeDiskSummary(frame.disks);
  const net = computeNetworkTotals(frame.networks);
  return {
    ts: frame.ts,
    cpuUsage: frame.cpuUsage,
    cpuCores: frame.cpuCores,
    memTotal: frame.memTotal,
    memUsed: frame.memUsed,
    memUsageRate: frame.memUsageRate,
    diskTotal: disk.total,
    diskUsed: disk.used,
    diskUsageRate: disk.percent,
    rxRate: frame.rxRate,
    txRate: frame.txRate,
    netTotalRx: net.download,
    netTotalTx: net.upload,
    uptime: frame.uptime ?? 0,
    load1: frame.load1,
  };
}

function projectPublicTrafficPlan(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { quotaBytes?: number | null; resetDay?: number; mode?: TrafficMode };
    return {
      quotaBytes: typeof parsed.quotaBytes === "number" && parsed.quotaBytes > 0 ? parsed.quotaBytes : null,
      resetDay: typeof parsed.resetDay === "number" ? parsed.resetDay : 1,
      mode: parsed.mode ?? ("sum" as TrafficMode),
    };
  } catch {
    return null;
  }
}

function projectPublicGeo(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { country?: string; region?: string; city?: string; lat?: number; lon?: number };
    return {
      country: parsed.country ?? "",
      region: parsed.region ?? "",
      city: parsed.city ?? "",
      lat: parsed.lat,
      lon: parsed.lon,
    };
  } catch {
    return null;
  }
}

export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get("/status/:userId", (c) => {
  const userId = Number(c.req.param("userId"));
  if (!Number.isInteger(userId) || userId <= 0) {
    return c.json({ success: false, message: "Invalid user ID" }, 400);
  }

  const db = c.get("db");
  const cfg = db.get<{ id: number; title: string; description: string; logo_url: string; custom_css: string }>(
    "SELECT id, title, description, logo_url, custom_css FROM status_page_config WHERE user_id = ?",
    userId
  );
  if (!cfg) return c.json({ success: false, message: "Status page not found" }, 404);

  const monitors = db.all<{ id: number; name: string; url: string; status: string; response_ms: number; last_checked: string | null }>(
    `SELECT m.id, m.name, m.url, m.status, m.response_ms, m.last_checked
     FROM monitors m
     INNER JOIN status_page_monitors spm ON spm.monitor_id = m.id
     WHERE spm.config_id = ?
     ORDER BY m.sort_order ASC, m.id ASC`,
    cfg.id
  );

  const monitorStats = monitors.map((m) => {
    const daily = db.all<{ date: string; availability: number; avg_ms: number }>(
      "SELECT date, availability, avg_ms FROM monitor_daily_stats WHERE monitor_id = ? ORDER BY date DESC LIMIT 30",
      m.id
    );
    return { ...m, daily: daily.reverse() };
  });

  const agents = db.all<{
    id: number; name: string; status: string; os: string; uptime: number;
    group_name: string | null; geo_json: string | null; traffic_json: string | null; last_seen: string | null;
  }>(
    `SELECT a.id, a.name, a.status, a.os, a.uptime, a.group_name, a.geo_json, a.traffic_json, a.last_seen
     FROM agents a
     INNER JOIN status_page_agents spa ON spa.agent_id = a.id
     WHERE spa.config_id = ?
     ORDER BY a.sort_order ASC, a.id ASC`,
    cfg.id
  );

  const hub = c.get("hub");
  const agentsWithLive = agents.map((a) => {
    const latest = hub.getLatest(a.id);
    return {
      id: a.id,
      name: a.name,
      status: a.status,
      os: a.os,
      uptime: a.uptime,
      groupName: a.group_name,
      lastSeen: a.last_seen,
      geo: projectPublicGeo(a.geo_json),
      trafficPlan: projectPublicTrafficPlan(a.traffic_json),
      latest: latest ? projectPublicTelemetry(latest) : null,
    };
  });

  return c.json({
    success: true,
    data: {
      title: cfg.title,
      description: cfg.description,
      logoUrl: cfg.logo_url,
      customCss: cfg.custom_css,
      monitors: monitorStats,
      agents: agentsWithLive,
    },
  });
});

publicRoutes.get("/agents/:id/metrics", (c) => {
  const agentId = Number(c.req.param("id"));
  if (!Number.isInteger(agentId) || agentId <= 0) return c.json({ success: false }, 400);

  const isPublished = c.get("db").get<{ agent_id: number }>(
    "SELECT agent_id FROM status_page_agents WHERE agent_id = ? LIMIT 1",
    agentId
  );
  if (!isPublished) return c.json({ success: false, message: "Agent is not published" }, 404);

  return c.json({
    success: true,
    live: c.get("hub").getLiveSeries(agentId, 120).map(projectPublicTelemetry),
  });
});
