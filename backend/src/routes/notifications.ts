import { Hono } from "hono";
import { z } from "zod";
import {
  agentAlertRuleSchema,
  alertOverrideSchema,
  channelConfigSchema,
  monitorAlertRuleSchema,
} from "../../../shared/contracts";
import type { AppEnv } from "../types";

const createChannelSchema = z.object({
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean().default(true),
  config: channelConfigSchema,
});

const templateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(["monitor", "agent", "security", "ports"]),
  subject: z.string().min(1).max(200),
  content: z.string().min(1).max(4000),
});

const REDACTED_PLACEHOLDER = "••••••••";
const REDACTED_KEYS = new Set(["apiKey", "botToken", "secret"]);

function redactChannelConfig(raw: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    safe[key] = REDACTED_KEYS.has(key) && typeof val === "string" && val.length > 0 ? REDACTED_PLACEHOLDER : val;
  }
  return safe;
}

function mergePreservedSecrets(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...incoming };
  for (const key of REDACTED_KEYS) {
    const val = merged[key];
    if ((val === REDACTED_PLACEHOLDER || val === "") && typeof existing[key] === "string") {
      merged[key] = existing[key];
    }
  }
  return merged;
}

export const notificationRoutes = new Hono<AppEnv>();

notificationRoutes.get("/", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const channels = db
    .all<{ id: number; name: string; type: string; config_json: string; enabled: number; created_at: string }>(
      "SELECT id, name, type, config_json, enabled, created_at FROM notification_channels WHERE user_id = ? ORDER BY id DESC",
      userId
    )
    .map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      config: redactChannelConfig(JSON.parse(r.config_json) as Record<string, unknown>),
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
    }));

  const templates = db.all(
    "SELECT id, name, type, subject, content, is_default AS isDefault FROM notification_templates WHERE user_id = ? OR is_default = 1 ORDER BY is_default DESC, id ASC",
    userId
  );

  const globalMon = db.get<{ rules_json: string }>(
    "SELECT rules_json FROM notification_rules WHERE user_id = ? AND scope = 'global_monitor' AND target_id = 0",
    userId
  );
  const globalAgent = db.get<{ rules_json: string }>(
    "SELECT rules_json FROM notification_rules WHERE user_id = ? AND scope = 'global_agent' AND target_id = 0",
    userId
  );
  const history = db.all(
    "SELECT id, type, target_id AS targetId, channel_id AS channelId, status, subject, content, error, sent_at AS sentAt FROM notification_history WHERE user_id = ? ORDER BY sent_at DESC LIMIT 60",
    userId
  );

  return c.json({
    success: true,
    channels,
    templates,
    rules: {
      monitor: monitorAlertRuleSchema.parse(globalMon ? JSON.parse(globalMon.rules_json) : {}),
      agent: agentAlertRuleSchema.parse(globalAgent ? JSON.parse(globalAgent.rules_json) : {}),
    },
    history,
  });
});

notificationRoutes.post("/channels", async (c) => {
  const parsed = createChannelSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid channel config", issues: parsed.error.issues }, 400);

  const now = new Date().toISOString();
  const { name, enabled, config } = parsed.data;
  const { type, ...rest } = config;
  const res = c.get("db").run(
    "INSERT INTO notification_channels (user_id, name, type, config_json, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    c.get("user").id,
    name,
    type,
    JSON.stringify(rest),
    enabled ? 1 : 0,
    now,
    now
  );
  return c.json({ success: true, id: Number(res.lastInsertRowid) }, 201);
});

notificationRoutes.put("/channels/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const db = c.get("db");
  const userId = c.get("user").id;
  const existing = db.get<{ type: string; config_json: string }>(
    "SELECT type, config_json FROM notification_channels WHERE id = ? AND user_id = ?",
    id,
    userId
  );
  if (!existing) return c.json({ success: false, message: "Channel not found" }, 404);

  const rawBody = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!rawBody || typeof rawBody !== "object") {
    return c.json({ success: false, message: "Invalid channel update" }, 400);
  }
  const existingCfg = JSON.parse(existing.config_json) as Record<string, unknown>;
  const mergedConfig =
    rawBody.config && typeof rawBody.config === "object"
      ? mergePreservedSecrets(rawBody.config as Record<string, unknown>, existingCfg)
      : rawBody.config;

  const parsed = createChannelSchema.safeParse({ ...rawBody, config: mergedConfig });
  if (!parsed.success) return c.json({ success: false, message: "Invalid channel update", issues: parsed.error.issues }, 400);

  const { name, enabled, config } = parsed.data;
  const { type, ...rest } = config;
  db.run(
    "UPDATE notification_channels SET name = ?, type = ?, config_json = ?, enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?",
    name,
    type,
    JSON.stringify(rest),
    enabled ? 1 : 0,
    new Date().toISOString(),
    id,
    userId
  );
  return c.json({ success: true });
});

notificationRoutes.post("/channels/:id/test", async (c) => {
  const id = Number(c.req.param("id"));
  const row = c.get("db").get<{ type: string; config_json: string }>(
    "SELECT type, config_json FROM notification_channels WHERE id = ? AND user_id = ?",
    id,
    c.get("user").id
  );
  if (!row) return c.json({ success: false, message: "Channel not found" }, 404);
  const parsed = channelConfigSchema.safeParse({ type: row.type, ...JSON.parse(row.config_json) });
  if (!parsed.success) return c.json({ success: false, message: "Invalid stored channel config" }, 400);
  const res = await c.get("notifier").sendViaChannel(
    parsed.data,
    "[Nebula-probe] 测试通知",
    `通知渠道连通性测试时间：${new Date().toISOString()}`
  );
  return c.json({ success: res.ok, message: res.ok ? "测试通知已发送" : res.error }, res.ok ? 200 : 502);
});

notificationRoutes.delete("/channels/:id", (c) => {
  const id = Number(c.req.param("id"));
  const res = c.get("db").run("DELETE FROM notification_channels WHERE id = ? AND user_id = ?", id, c.get("user").id);
  if (res.changes === 0) return c.json({ success: false, message: "Channel not found" }, 404);
  return c.json({ success: true });
});

notificationRoutes.post("/channels/test", async (c) => {
  const parsed = channelConfigSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid channel config" }, 400);
  const res = await c.get("notifier").sendViaChannel(
    parsed.data,
    "[Nebula-probe] Test Notification",
    `Channel connectivity test at ${new Date().toISOString()}`
  );
  return c.json({ success: res.ok, message: res.ok ? "Test sent" : res.error }, res.ok ? 200 : 502);
});

notificationRoutes.post("/templates", async (c) => {
  const parsed = templateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid template" }, 400);
  const now = new Date().toISOString();
  const res = c.get("db").run(
    "INSERT INTO notification_templates (user_id, name, type, subject, content, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
    c.get("user").id,
    parsed.data.name,
    parsed.data.type,
    parsed.data.subject,
    parsed.data.content,
    now,
    now
  );
  return c.json({ success: true, id: Number(res.lastInsertRowid) }, 201);
});

notificationRoutes.put("/templates/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = templateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid template update" }, 400);
  const user = c.get("user");
  const res = c.get("db").run(
    "UPDATE notification_templates SET name = ?, type = ?, subject = ?, content = ?, updated_at = ? WHERE id = ? AND (user_id = ? OR (? = 'admin' AND is_default = 1))",
    parsed.data.name,
    parsed.data.type,
    parsed.data.subject,
    parsed.data.content,
    new Date().toISOString(),
    id,
    user.id,
    user.role
  );
  if (res.changes === 0) return c.json({ success: false, message: "Template not found" }, 404);
  return c.json({ success: true });
});

notificationRoutes.delete("/templates/:id", (c) => {
  const id = Number(c.req.param("id"));
  const res = c.get("db").run(
    "DELETE FROM notification_templates WHERE id = ? AND user_id = ? AND is_default = 0",
    id,
    c.get("user").id
  );
  if (res.changes === 0) return c.json({ success: false, message: "Template not found or protected" }, 404);
  return c.json({ success: true });
});

notificationRoutes.put("/rules/global", async (c) => {
  const parsed = z
    .object({ monitor: monitorAlertRuleSchema, agent: agentAlertRuleSchema })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid rules payload" }, 400);

  const db = c.get("db");
  const userId = c.get("user").id;
  const now = new Date().toISOString();
  db.transaction(() => {
    db.run(
      `INSERT INTO notification_rules (user_id, scope, target_id, mode, rules_json, updated_at)
       VALUES (?, 'global_monitor', 0, 'custom', ?, ?)
       ON CONFLICT(user_id, scope, target_id) DO UPDATE SET rules_json = excluded.rules_json, updated_at = excluded.updated_at`,
      userId,
      JSON.stringify(parsed.data.monitor),
      now
    );
    db.run(
      `INSERT INTO notification_rules (user_id, scope, target_id, mode, rules_json, updated_at)
       VALUES (?, 'global_agent', 0, 'custom', ?, ?)
       ON CONFLICT(user_id, scope, target_id) DO UPDATE SET rules_json = excluded.rules_json, updated_at = excluded.updated_at`,
      userId,
      JSON.stringify(parsed.data.agent),
      now
    );
  });
  return c.json({ success: true });
});

notificationRoutes.get("/rules/:scope/:targetId", (c) => {
  const scope = c.req.param("scope");
  const targetId = Number(c.req.param("targetId"));
  if ((scope !== "monitor" && scope !== "agent") || !Number.isInteger(targetId) || targetId <= 0) {
    return c.json({ success: false, message: "Invalid rule target" }, 400);
  }
  const row = c.get("db").get<{ mode: string; rules_json: string }>(
    "SELECT mode, rules_json FROM notification_rules WHERE user_id = ? AND scope = ? AND target_id = ?",
    c.get("user").id,
    scope,
    targetId
  );
  const schema = scope === "monitor" ? monitorAlertRuleSchema : agentAlertRuleSchema;
  const rules = schema.parse(row && row.mode === "custom" ? JSON.parse(row.rules_json) : {});
  return c.json({
    success: true,
    override: {
      mode: (row?.mode as "inherit" | "off" | "custom") ?? "inherit",
      rules,
    },
  });
});

notificationRoutes.put("/rules/:scope/:targetId", async (c) => {
  const scope = c.req.param("scope");
  const targetId = Number(c.req.param("targetId"));
  if ((scope !== "monitor" && scope !== "agent") || !Number.isInteger(targetId) || targetId <= 0) {
    return c.json({ success: false, message: "Invalid rule target" }, 400);
  }
  const parsed = alertOverrideSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid override payload" }, 400);

  const now = new Date().toISOString();
  c.get("db").run(
    `INSERT INTO notification_rules (user_id, scope, target_id, mode, rules_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, scope, target_id) DO UPDATE SET mode = excluded.mode, rules_json = excluded.rules_json, updated_at = excluded.updated_at`,
    c.get("user").id,
    scope,
    targetId,
    parsed.data.mode,
    parsed.data.mode === "custom" ? JSON.stringify(parsed.data.rules) : "{}",
    now
  );
  return c.json({ success: true });
});
