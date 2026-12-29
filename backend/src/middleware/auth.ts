import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { verifyJwt } from "../security/tokens";

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) {
    return c.json({ success: false, message: "Unauthorized" }, 401);
  }
  const token = header.slice(7).trim();
  const claims = verifyJwt(token, c.get("config").jwtSecret);
  if (!claims) {
    return c.json({ success: false, message: "Invalid or expired token" }, 401);
  }

  const db = c.get("db");
  const currentSv = db.getSetting("session_version");
  if (!currentSv || claims.sv !== currentSv) {
    return c.json({ success: false, message: "Session invalidated, please sign in again" }, 401);
  }

  const user = db.get<{ id: number; username: string; role: "admin" | "user" }>(
    "SELECT id, username, role FROM users WHERE id = ?",
    claims.sub
  );
  if (!user) {
    return c.json({ success: false, message: "User not found" }, 401);
  }

  c.set("user", {
    id: user.id,
    username: user.username,
    role: user.role,
    sessionVersion: currentSv,
  });
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get("user");
  if (!user || user.role !== "admin") {
    return c.json({ success: false, message: "Administrator privileges required" }, 403);
  }
  await next();
};

export const requireAgentAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const bearer = c.req.header("Authorization");
  const token = (c.req.header("X-Agent-Token") ?? (bearer?.startsWith("Bearer ") ? bearer.slice(7) : "")).trim();
  if (!token) {
    return c.json({ success: false, message: "Missing agent token" }, 401);
  }

  const agent = c.get("db").get<{ id: number; name: string; created_by: number; token: string }>(
    "SELECT id, name, created_by, token FROM agents WHERE token = ?",
    token
  );
  if (!agent) {
    return c.json({ success: false, message: "Unknown agent token" }, 401);
  }

  c.set("agent", {
    id: agent.id,
    name: agent.name,
    createdBy: agent.created_by,
    token: agent.token,
  });
  await next();
};
