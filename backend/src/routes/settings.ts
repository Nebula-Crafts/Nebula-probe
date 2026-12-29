import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin } from "../middleware/auth";
import type { AppEnv } from "../types";

export const settingsRoutes = new Hono<AppEnv>();

settingsRoutes.use("*", requireAdmin);

settingsRoutes.get("/", (c) => {
  const db = c.get("db");
  return c.json({
    success: true,
    settings: {
      allowNewUserRegistration: db.getSetting("allow_new_user_registration") === "true",
    },
  });
});

settingsRoutes.put("/", async (c) => {
  const parsed = z.object({ allowNewUserRegistration: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, message: "Invalid settings payload" }, 400);
  c.get("db").setSetting("allow_new_user_registration", String(parsed.data.allowNewUserRegistration));
  return c.json({ success: true });
});
