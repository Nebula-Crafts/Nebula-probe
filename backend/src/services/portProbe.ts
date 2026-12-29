import net from "node:net";
import { performance } from "node:perf_hooks";
import type { PortExposure } from "../../../shared/contracts";
import { classifyPortRisk, isPublicBindAddress } from "../../../shared/security";
import type { AppDatabase } from "../db/sqlite";

export interface PortProbeResult {
  readonly port: number;
  readonly reachable: boolean;
  readonly latencyMs: number | null;
}

const PROBE_TIMEOUT_MS = 1500;
const MAX_CONCURRENT_PORT_PROBES = 16;

export function probeTcpPort(host: string, port: number, timeoutMs = PROBE_TIMEOUT_MS): Promise<PortProbeResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (reachable: boolean) => {
      if (settled) return;
      settled = true;
      const latencyMs = reachable ? Math.round((performance.now() - start) * 100) / 100 : null;
      socket.destroy();
      resolve({ port, reachable, latencyMs });
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

export async function runExternalPortAudit(
  db: AppDatabase,
  agentId: number,
  targetHost: string,
  extraPorts: readonly number[] = []
): Promise<{ checked: number; publicOpen: number }> {
  const rows = db.all<{ port: number; protocol: "tcp" | "udp"; bind_address: string }>(
    "SELECT port, protocol, bind_address FROM agent_ports WHERE agent_id = ? AND protocol = 'tcp'",
    agentId
  );

  const portSet = new Set<number>(
    rows.filter((r) => isPublicBindAddress(r.bind_address)).map((r) => r.port)
  );
  for (const p of extraPorts) {
    if (Number.isInteger(p) && p >= 1 && p <= 65535) portSet.add(p);
  }

  const ports = [...portSet];
  const now = new Date().toISOString();
  let publicOpen = 0;

  let cursor = 0;
  const worker = async () => {
    while (cursor < ports.length) {
      const port = ports[cursor++];
      const res = await probeTcpPort(targetHost, port);
      const exposure: PortExposure = res.reachable ? "public_open" : "public_filtered";
      if (res.reachable) publicOpen++;
      const { service, risk } = classifyPortRisk(port, exposure);

      const exists = rows.some((r) => r.port === port);
      if (exists) {
        db.run(
          `UPDATE agent_ports
           SET exposure = ?, service_name = COALESCE(NULLIF(service_name, ''), ?), risk = ?,
               external_latency_ms = ?, external_checked_at = ?, updated_at = ?
           WHERE agent_id = ? AND port = ? AND protocol = 'tcp'`,
          exposure,
          service,
          risk,
          res.latencyMs,
          now,
          now,
          agentId,
          port
        );
      } else if (res.reachable) {
        db.run(
          `INSERT INTO agent_ports
           (agent_id, port, protocol, bind_address, process_name, pid, exposure, service_name, risk, external_latency_ms, external_checked_at, updated_at)
           VALUES (?, ?, 'tcp', '0.0.0.0', 'external-detected', 0, 'public_open', ?, ?, ?, ?, ?)
           ON CONFLICT(agent_id, port, protocol) DO UPDATE SET
             exposure = 'public_open', risk = excluded.risk, external_latency_ms = excluded.external_latency_ms,
             external_checked_at = excluded.external_checked_at, updated_at = excluded.updated_at`,
          agentId,
          port,
          service,
          risk,
          res.latencyMs,
          now,
          now
        );
      }
    }
  };

  const workers = Array.from({ length: Math.min(MAX_CONCURRENT_PORT_PROBES, ports.length) }, () => worker());
  await Promise.all(workers);

  return { checked: ports.length, publicOpen };
}
