import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { requireAuth } from "./middleware/auth";
import { agentIngestRoutes } from "./routes/agentIngest";
import { agentRoutes } from "./routes/agents";
import { authRoutes } from "./routes/auth";
import { backupRoutes } from "./routes/backups";
import { dashboardRoutes } from "./routes/dashboard";
import { monitorRoutes } from "./routes/monitors";
import { notificationRoutes } from "./routes/notifications";
import { publicRoutes } from "./routes/public";
import { securityRoutes } from "./routes/security";
import { settingsRoutes } from "./routes/settings";
import { statusRoutes } from "./routes/status";
import { userRoutes } from "./routes/users";
import type { AppDependencies, AppEnv } from "./types";

const MIME_MAP: Readonly<Record<string, string>> = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
});

function resolveSafeStaticFile(staticRoot: string, rawPathname: string): string {
  const root = path.resolve(staticRoot);
  const indexHtml = path.join(root, "index.html");
  let decoded = rawPathname;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return indexHtml;
  }
  const normalized = decoded.replace(/\\/g, "/");
  const candidate = path.resolve(root, `.${normalized.startsWith("/") ? normalized : `/${normalized}`}`);
  const withinRoot = candidate === root || candidate.startsWith(root + path.sep);
  if (withinRoot && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return indexHtml;
}

export function createApp(deps: AppDependencies) {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    console.error("Unhandled request error:", err);
    return c.json({ success: false, message: "Internal server error" }, 500);
  });

  app.use("*", async (c, next) => {
    c.set("config", deps.config);
    c.set("db", deps.db);
    c.set("hub", deps.hub);
    c.set("notifier", deps.notifier);
    c.set("scheduler", deps.scheduler);
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "same-origin");
  });

  app.use("/api/*", cors({ origin: "*", allowMethods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"] }));

  app.get("/api/health", (c) => c.json({ ok: true, service: "nebula-probe", ts: Date.now() }));

  app.route("/api/auth", authRoutes);
  app.route("/api/public", publicRoutes);
  app.route("/api/agent", agentIngestRoutes);

  const authed = new Hono<AppEnv>();
  authed.use("*", requireAuth);
  authed.route("/dashboard", dashboardRoutes);
  authed.route("/monitors", monitorRoutes);
  authed.route("/agents", agentRoutes);
  authed.route("/security", securityRoutes);
  authed.route("/notifications", notificationRoutes);
  authed.route("/status", statusRoutes);
  authed.route("/users", userRoutes);
  authed.route("/settings", settingsRoutes);
  authed.route("/backups", backupRoutes);

  app.route("/api", authed);

  app.all("/api/*", (c) => c.json({ success: false, message: "API route not found" }, 404));

  app.get("*", (c) => {
    const resolved = resolveSafeStaticFile(deps.config.staticDir, new URL(c.req.url).pathname);
    if (!fs.existsSync(resolved)) {
      return c.text("Frontend build not found. Run pnpm run build:frontend first.", 404);
    }
    const ext = path.extname(resolved).toLowerCase();
    const body = fs.readFileSync(resolved);
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": MIME_MAP[ext] ?? "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "same-origin",
      },
    });
  });

  return app;
}
