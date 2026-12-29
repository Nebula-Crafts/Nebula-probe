import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";

const statusConfigSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().max(400).default(""),
  logoUrl: z.string().max(500).default(""),
  customCss: z.string().max(8000).default(""),
  monitorIds: z.array(z.number().int().positive()).default([]),
  agentIds: z.array(z.number().int().positive()).default([]),
});

export const statusRoutes = new Hono<AppEnv>();

statusRoutes.get("/config", (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  let cfg = db.get<{ id: number; title: string; description: string; logo_url: string; custom_css: string }>(
    "SELECT id, title, description, logo_url, custom_css FROM status_page_config WHERE user_id = ?",
    userId
  );
  if (!cfg) {
    const now = new Date().toISOString();
    const res = db.run(
      "INSERT INTO status_page_config (user_id, title, description, logo_url, custom_css, updated_at) VALUES (?, 'Nebula-probe Status', 'Real-time service status', '', '', ?)",
      userId,
      now
    );
    cfg = { id: Number(res.lastInsertRowid), title: "Nebula-probe Status", description: "Real-time service status", logo_url: "", custom_css: "" };
  }

  const monitorIds = db.all<{ monitor_id: number }>("SELECT monitor_id FROM status_page_monitors WHERE config_id = ?", cfg.id).map((r) => r.monitor_id);
  const agentIds = db.all<{ agent_id: number }>("SELECT agent_id FROM status_page_agents WHERE config_id = ?", cfg.id).map((r) => r.agent_id);

  return c.json({
    success: true,
    config: {
      userId,
      title: cfg.title,
      description: cfg.description,
      logoUrl: cfg.logo_url,
      customCss: cfg.custom_css,
      monitorIds,
      agentIds,
    },
  });
});

statusRoutes.put("/config", async (c) => {
  const parsed = statusConfigSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid status page config" }, 400);

  const db = c.get("db");
  const userId = c.get("user").id;
  const d = parsed.data;
  const now = new Date().toISOString();

  db.transaction(() => {
    db.run(
      `INSERT INTO status_page_config (user_id, title, description, logo_url, custom_css, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         title = excluded.title, description = excluded.description,
         logo_url = excluded.logo_url, custom_css = excluded.custom_css, updated_at = excluded.updated_at`,
      userId,
      d.title,
      d.description,
      d.logoUrl,
      d.customCss,
      now
    );
    const cfg = db.get<{ id: number }>("SELECT id FROM status_page_config WHERE user_id = ?", userId)!;
    db.run("DELETE FROM status_page_monitors WHERE config_id = ?", cfg.id);
    db.run("DELETE FROM status_page_agents WHERE config_id = ?", cfg.id);

    for (const mid of d.monitorIds) {
      const owned = db.get<{ id: number }>("SELECT id FROM monitors WHERE id = ? AND created_by = ?", mid, userId);
      if (owned) db.run("INSERT OR IGNORE INTO status_page_monitors (config_id, monitor_id) VALUES (?, ?)", cfg.id, mid);
    }
    for (const aid of d.agentIds) {
      const owned = db.get<{ id: number }>("SELECT id FROM agents WHERE id = ? AND created_by = ?", aid, userId);
      if (owned) db.run("INSERT OR IGNORE INTO status_page_agents (config_id, agent_id) VALUES (?, ?)", cfg.id, aid);
    }
  });

  return c.json({ success: true });
});
