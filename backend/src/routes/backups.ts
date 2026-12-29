import crypto from "node:crypto";
import type { SQLInputValue } from "node:sqlite";
import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { BACKUP_MODES } from "../../../shared/contracts";
import { BACKUP_CORE_TABLES, BACKUP_HISTORY_TABLES } from "../db/sqlite";
import { requireAdmin } from "../middleware/auth";
import type { AppEnv } from "../types";

const rowSchema = z.record(z.union([z.string(), z.number().finite(), z.null()]));
const snapshotSchema = z.object({
  version: z.literal(2),
  mode: z.enum(BACKUP_MODES),
  createdAt: z.string().datetime(),
  tables: z.record(z.array(rowSchema)),
});

const exportSchema = z.object({
  mode: z.enum(BACKUP_MODES),
  password: z.string().min(1),
});

const restoreSchema = z.object({
  password: z.string().min(1),
  confirm: z.literal("REPLACE"),
  snapshot: snapshotSchema,
});

const ALLOWED_TABLES = new Set<string>([...BACKUP_CORE_TABLES, ...BACKUP_HISTORY_TABLES]);

export const backupRoutes = new Hono<AppEnv>();
backupRoutes.use("*", requireAdmin);

backupRoutes.post("/export", async (c) => {
  const parsed = exportSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid export request" }, 400);

  const db = c.get("db");
  const admin = db.get<{ password: string }>("SELECT password FROM users WHERE id = ?", c.get("user").id);
  if (!admin || !bcrypt.compareSync(parsed.data.password, admin.password)) {
    return c.json({ success: false, message: "Administrator password incorrect" }, 403);
  }

  const tables: Record<string, Record<string, unknown>[]> = {};
  const list = parsed.data.mode === "full"
    ? [...BACKUP_CORE_TABLES, ...BACKUP_HISTORY_TABLES]
    : [...BACKUP_CORE_TABLES];
  for (const name of list) {
    tables[name] = db.all<Record<string, unknown>>(`SELECT * FROM ${name}`);
  }

  c.header("Cache-Control", "no-store");
  return c.json({
    success: true,
    snapshot: { version: 2 as const, mode: parsed.data.mode, createdAt: new Date().toISOString(), tables },
  });
});

backupRoutes.post("/restore", async (c) => {
  const parsed = restoreSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid restore request" }, 400);

  const db = c.get("db");
  const admin = db.get<{ password: string }>("SELECT password FROM users WHERE id = ?", c.get("user").id);
  if (!admin || !bcrypt.compareSync(parsed.data.password, admin.password)) {
    return c.json({ success: false, message: "Administrator password incorrect" }, 403);
  }

  const { tables } = parsed.data.snapshot;
  for (const key of Object.keys(tables)) {
    if (!ALLOWED_TABLES.has(key)) return c.json({ success: false, message: `Unknown table: ${key}` }, 400);
  }
  const userRows = tables.users ?? [];
  const hasValidAdmin = userRows.some(
    (u) => u.role === "admin" && typeof u.username === "string" && u.username.length > 0 && typeof u.password === "string" && u.password.length > 0
  );
  if (!hasValidAdmin) {
    return c.json({ success: false, message: "Snapshot must contain at least one administrator account" }, 400);
  }

  const allTables = [...BACKUP_CORE_TABLES, ...BACKUP_HISTORY_TABLES];
  db.raw.exec("PRAGMA foreign_keys = OFF");
  try {
    db.transaction(() => {
      for (const name of [...allTables].reverse()) {
        db.run(`DELETE FROM ${name}`);
      }
      for (const name of allTables) {
        const rows = tables[name] ?? [];
        if (rows.length === 0) continue;
        const validCols = new Set(
          db.all<{ name: string }>(`PRAGMA table_info(${name})`).map((col) => col.name)
        );
        for (const row of rows) {
          const cols = Object.keys(row).filter((col) => validCols.has(col));
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => "?").join(",");
          const vals = cols.map((col) => row[col] as SQLInputValue);
          db.run(`INSERT INTO ${name} (${cols.join(",")}) VALUES (${placeholders})`, ...vals);
        }
      }
      db.setSetting("session_version", crypto.randomUUID());
    });
  } finally {
    db.raw.exec("PRAGMA foreign_keys = ON");
  }

  return c.json({ success: true, message: "Backup restored; please sign in again" });
});
