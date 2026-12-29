import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { AppEnv } from "../types";
import { requireAuth } from "../middleware/auth";
import { signJwt } from "../security/tokens";

const credentialsSchema = z.object({
  username: z.string().trim().min(2).max(64),
  password: z.string().min(6).max(128),
  email: z.string().email().optional().or(z.literal("")),
});

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/registration-status", (c) => {
  const allowed = c.get("db").getSetting("allow_new_user_registration") === "true";
  return c.json({ success: true, allowed });
});

authRoutes.post("/login", async (c) => {
  const parsed = credentialsSchema.pick({ username: true, password: true }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid credentials format" }, 400);

  const db = c.get("db");
  const user = db.get<{ id: number; username: string; password: string; email: string | null; role: "admin" | "user" }>(
    "SELECT id, username, password, email, role FROM users WHERE username = ?",
    parsed.data.username
  );
  if (!user || !bcrypt.compareSync(parsed.data.password, user.password)) {
    return c.json({ success: false, message: "Invalid username or password" }, 401);
  }

  const sv = db.getSetting("session_version") ?? "v1";
  const token = signJwt({ sub: user.id, username: user.username, role: user.role, sv }, c.get("config").jwtSecret);
  return c.json({
    success: true,
    token,
    user: { id: user.id, username: user.username, email: user.email, role: user.role },
  });
});

authRoutes.post("/register", async (c) => {
  const db = c.get("db");
  if (db.getSetting("allow_new_user_registration") !== "true") {
    return c.json({ success: false, message: "Registration is disabled" }, 403);
  }

  const parsed = credentialsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid registration payload" }, 400);

  const existing = db.get<{ id: number }>("SELECT id FROM users WHERE username = ?", parsed.data.username);
  if (existing) return c.json({ success: false, message: "Username already taken" }, 409);

  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(parsed.data.password, 10);
  const res = db.run(
    "INSERT INTO users (username, password, email, role, created_at, updated_at) VALUES (?, ?, ?, 'user', ?, ?)",
    parsed.data.username,
    hash,
    parsed.data.email || null,
    now,
    now
  );
  const userId = Number(res.lastInsertRowid);
  db.run(
    "INSERT OR IGNORE INTO status_page_config (user_id, title, description, logo_url, custom_css, updated_at) VALUES (?, ?, ?, '', '', ?)",
    userId,
    `${parsed.data.username} Status`,
    "Real-time monitoring status",
    now
  );
  return c.json({ success: true, user: { id: userId, username: parsed.data.username, role: "user" } }, 201);
});

authRoutes.get("/me", requireAuth, (c) => {
  const user = c.get("user");
  const row = c.get("db").get<{ id: number; username: string; email: string | null; role: string }>(
    "SELECT id, username, email, role FROM users WHERE id = ?",
    user.id
  );
  return c.json({ success: true, user: row });
});
