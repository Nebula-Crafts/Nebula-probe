import type { IncomingMessage } from "node:http";
import { serve } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { agentIngestPacketSchema } from "../../shared/contracts";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { AppDatabase } from "./db/sqlite";
import { processAgentPacket } from "./routes/agentIngest";
import { verifyJwt } from "./security/tokens";
import { NotifierService } from "./services/notifier";
import { ProbeScheduler } from "./services/probeScheduler";
import { TelemetryHub } from "./services/telemetryHub";

const config = loadConfig();
const db = new AppDatabase(config.dbPath);
const notifier = new NotifierService(db);
const hub = new TelemetryHub(db, notifier);
const scheduler = new ProbeScheduler(db, hub, notifier, config.probeConcurrency, config.probeTickMs);
const app = createApp({ config, db, hub, notifier, scheduler });

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`Nebula-probe server listening on http://${info.address}:${info.port}`);
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req: IncomingMessage, socket, head) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname === "/api/live") {
    const token = url.searchParams.get("token") ?? "";
    const claims = verifyJwt(token, config.jwtSecret);
    const sv = db.getSetting("session_version");
    if (!claims || !sv || claims.sv !== sv) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      hub.addViewer(ws, claims.sub);
      ws.on("close", () => hub.removeViewer(ws));
      ws.on("error", () => hub.removeViewer(ws));
    });
    return;
  }

  if (url.pathname === "/api/agent/ws") {
    const token = (req.headers["x-agent-token"] as string | undefined) ?? url.searchParams.get("token") ?? "";
    const agent = db.get<{ id: number; name: string; created_by: number }>(
      "SELECT id, name, created_by FROM agents WHERE token = ?",
      token.trim()
    );
    if (!agent) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    const remoteIp =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
      req.socket.remoteAddress?.replace(/^::ffff:/, "");

    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on("message", (raw) => {
        try {
          const parsed = agentIngestPacketSchema.safeParse(JSON.parse(raw.toString("utf8")));
          if (parsed.success) {
            processAgentPacket(db, hub, notifier, { id: agent.id, name: agent.name, createdBy: agent.created_by }, parsed.data, remoteIp);
          }
        } catch {
          // Ignore malformed frame without crashing stream
        }
      });
    });
    return;
  }

  socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
  socket.destroy();
});

scheduler.start();

const shutdown = () => {
  scheduler.stop();
  wss.close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
