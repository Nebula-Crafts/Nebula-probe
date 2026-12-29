import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { USER_ROLES } from "../../../shared/contracts";
import { requireAdmin } from "../middleware/auth";
import type { AppEnv } from "../types";

const createUserSchema = z.object({
  username: z.string().trim().min(2).max(64),
  password: z.string().min(6).max(128),
  email: z.string().email().optional().or(z.literal("")),
  role: z.enum(USER_ROLES).default("user"),
});

const updateUserSchema = z.object({
  username: z.string().trim().min(2).max(64).optional(),
  email: z.string().email().nullable().optional().or(z.literal("")),
  role: z.enum(USER_ROLES).optional(),
  password: z.string().min(6).max(128).optional(),
});

const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6).max(128),
});

export const userRoutes = new Hono<AppEnv>();

userRoutes.post("/me/password", async (c) => {
  const parsed = passwordChangeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid password payload" }, 400);

  const db = c.get("db");
  const userId = c.get("user").id;
  const row = db.get<{ password: string }>("SELECT password FROM users WHERE id = ?", userId);
  if (!row || !bcrypt.compareSync(parsed.data.currentPassword, row.password)) {
    return c.json({ success: false, message: "Current password is incorrect" }, 403);
  }
  db.run(
    "UPDATE users SET password = ?, updated_at = ? WHERE id = ?",
    bcrypt.hashSync(parsed.data.newPassword, 10),
    new Date().toISOString(),
    userId
  );
  return c.json({ success: true });
});

userRoutes.get("/", requireAdmin, (c) => {
  const users = c.get("db").all(
    "SELECT id, username, email, role, created_at AS createdAt FROM users ORDER BY id ASC"
  );
  return c.json({ success: true, users });
});

userRoutes.post("/", requireAdmin, async (c) => {
  const parsed = createUserSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid user input" }, 400);

  const db = c.get("db");
  const dup = db.get<{ id: number }>("SELECT id FROM users WHERE username = ?", parsed.data.username);
  if (dup) return c.json({ success: false, message: "Username already exists" }, 409);

  const now = new Date().toISOString();
  const res = db.run(
    "INSERT INTO users (username, password, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    parsed.data.username,
    bcrypt.hashSync(parsed.data.password, 10),
    parsed.data.email || null,
    parsed.data.role,
    now,
    now
  );
  return c.json({ success: true, id: Number(res.lastInsertRowid) }, 201);
});

userRoutes.put("/:id", requireAdmin, async (c) => {
  const id = Number(c.req.param("id"));
  const parsed = updateUserSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid update payload" }, 400);

  const db = c.get("db");
  const existing = db.get<{ id: number; username: string; email: string | null; role: string; password: string }>(
    "SELECT * FROM users WHERE id = ?",
    id
  );
  if (!existing) return c.json({ success: false, message: "User not found" }, 404);

  const d = parsed.data;
  db.run(
    "UPDATE users SET username = ?, email = ?, role = ?, password = ?, updated_at = ? WHERE id = ?",
    d.username ?? existing.username,
    d.email !== undefined ? (d.email || null) : existing.email,
    d.role ?? existing.role,
    d.password ? bcrypt.hashSync(d.password, 10) : existing.password,
    new Date().toISOString(),
    id
  );
  return c.json({ success: true });
});

userRoutes.delete("/:id", requireAdmin, (c) => {
  const id = Number(c.req.param("id"));
  if (id === c.get("user").id) return c.json({ success: false, message: "Cannot delete active admin" }, 400);
  const res = c.get("db").run("DELETE FROM users WHERE id = ?", id);
  if (res.changes === 0) return c.json({ success: false, message: "User not found" }, 404);
  return c.json({ success: true });
});
