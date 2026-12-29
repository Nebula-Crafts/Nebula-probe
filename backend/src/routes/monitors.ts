import { Hono } from "hono";
import { z } from "zod";
import { monitorInputSchema } from "../../../shared/contracts";
import type { AppEnv } from "../types";

export const monitorRoutes = new Hono<AppEnv>();

function formatMonitor(row: Record<string, unknown>) {
  return {
    id: row.id,
    sortOrder: row.sort_order,
    name: row.name,
    url: row.url,
    method: row.method,
    intervalSec: row.interval_sec,
    timeoutSec: row.timeout_sec,
    expectedStatus: row.expected_status,
    headers: JSON.parse(String(row.headers_json || "{}")),
    body: row.body,
    remark: row.remark,
    active: Boolean(row.active),
    status: row.status,
    responseMs: row.response_ms,
    lastChecked: row.last_checked,
    lastStatusCode: row.last_status_code,
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}

monitorRoutes.get("/", (c) => {
  const user = c.get("user");
  const rows = c.get("db").all<Record<string, unknown>>(
    "SELECT * FROM monitors WHERE created_by = ? ORDER BY sort_order ASC, id ASC",
    user.id
  );
  return c.json({ success: true, monitors: rows.map(formatMonitor) });
});

monitorRoutes.get("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const row = c.get("db").get<Record<string, unknown>>(
    "SELECT * FROM monitors WHERE id = ? AND created_by = ?",
    id,
    c.get("user").id
  );
  if (!row) return c.json({ success: false, message: "Monitor not found" }, 404);

  const history = c.get("db").all(
    "SELECT id, status, response_ms AS responseMs, status_code AS statusCode, error, checked_at AS checkedAt FROM monitor_history_24h WHERE monitor_id = ? ORDER BY checked_at DESC LIMIT 120",
    id
  );
  const daily = c.get("db").all(
    "SELECT date, total_checks AS totalChecks, up_checks AS upChecks, down_checks AS downChecks, avg_ms AS avgMs, min_ms AS minMs, max_ms AS maxMs, availability FROM monitor_daily_stats WHERE monitor_id = ? ORDER BY date DESC LIMIT 30",
    id
  );

  return c.json({ success: true, monitor: formatMonitor(row), history: history.reverse(), daily: daily.reverse() });
});

monitorRoutes.post("/", async (c) => {
  const parsed = monitorInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid monitor input", issues: parsed.error.issues }, 400);

  const now = new Date().toISOString();
  const d = parsed.data;
  const res = c.get("db").run(
    `INSERT INTO monitors
     (name, url, method, interval_sec, timeout_sec, expected_status, headers_json, body, remark, created_by, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    d.name,
    d.url,
    d.method,
    d.intervalSec,
    d.timeoutSec,
    d.expectedStatus,
    JSON.stringify(d.headers),
    d.body,
    d.remark,
    c.get("user").id,
    d.active ? 1 : 0,
    now,
    now
  );
  const id = Number(res.lastInsertRowid);
  const created = c.get("db").get<Record<string, unknown>>("SELECT * FROM monitors WHERE id = ?", id);
  return c.json({ success: true, monitor: created ? formatMonitor(created) : { id } }, 201);
});

monitorRoutes.put("/order", async (c) => {
  const parsed = z.object({ ids: z.array(z.number().int().positive()).min(1) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid order payload" }, 400);

  const db = c.get("db");
  const userId = c.get("user").id;
  db.transaction(() => {
    parsed.data.ids.forEach((id, index) => {
      db.run("UPDATE monitors SET sort_order = ? WHERE id = ? AND created_by = ?", index, id, userId);
    });
  });
  return c.json({ success: true });
});

monitorRoutes.put("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = monitorInputSchema.partial().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid monitor update" }, 400);

  const db = c.get("db");
  const existing = db.get<{
    name: string; url: string; method: string; interval_sec: number; timeout_sec: number;
    expected_status: number; headers_json: string; body: string; remark: string; active: number;
  }>(
    "SELECT * FROM monitors WHERE id = ? AND created_by = ?",
    id,
    c.get("user").id
  );
  if (!existing) return c.json({ success: false, message: "Monitor not found" }, 404);

  const d = parsed.data;
  db.run(
    `UPDATE monitors SET
       name = ?, url = ?, method = ?, interval_sec = ?, timeout_sec = ?, expected_status = ?,
       headers_json = ?, body = ?, remark = ?, active = ?, updated_at = ?
     WHERE id = ?`,
    d.name ?? existing.name,
    d.url ?? existing.url,
    d.method ?? existing.method,
    d.intervalSec ?? existing.interval_sec,
    d.timeoutSec ?? existing.timeout_sec,
    d.expectedStatus ?? existing.expected_status,
    d.headers ? JSON.stringify(d.headers) : existing.headers_json,
    d.body ?? existing.body,
    d.remark ?? existing.remark,
    d.active !== undefined ? (d.active ? 1 : 0) : existing.active,
    new Date().toISOString(),
    id
  );

  const updated = db.get<Record<string, unknown>>("SELECT * FROM monitors WHERE id = ?", id);
  return c.json({ success: true, monitor: updated ? formatMonitor(updated) : null });
});

monitorRoutes.delete("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const res = c.get("db").run("DELETE FROM monitors WHERE id = ? AND created_by = ?", id, c.get("user").id);
  if (res.changes === 0) return c.json({ success: false, message: "Monitor not found" }, 404);
  return c.json({ success: true });
});

monitorRoutes.post("/:id/check", async (c) => {
  const id = Number(c.req.param("id"));
  const owned = c.get("db").get<{ id: number }>("SELECT id FROM monitors WHERE id = ? AND created_by = ?", id, c.get("user").id);
  if (!owned) return c.json({ success: false, message: "Monitor not found" }, 404);
  const outcome = await c.get("scheduler").checkNow(id);
  return c.json({ success: true, result: outcome });
});
