import type { ServerLiveEvent, TelemetryFrame } from "../../../shared/contracts";
import { computeDiskSummary } from "../../../shared/format";
import { isPrivateOrLoopbackIp } from "../../../shared/geo";
import type { AppDatabase } from "../db/sqlite";
import type { NotifierService } from "./notifier";

export interface LiveSocket {
  send(data: string): void;
  readyState: number;
}

class RingBuffer<T> {
  private readonly items: T[] = [];
  constructor(private readonly capacity: number) {}

  push(item: T): void {
    this.items.push(item);
    if (this.items.length > this.capacity) {
      this.items.shift();
    }
  }

  values(): T[] {
    return [...this.items];
  }

  latest(): T | undefined {
    return this.items[this.items.length - 1];
  }
}

const PERSIST_INTERVAL_MS = 15_000;
const RECOVERY_HYSTERESIS_PCT = 5;
const MAX_RING_FRAMES = 600;

interface MetricAlertState {
  active: boolean;
  lastSentAt: number;
}

export class TelemetryHub {
  private readonly buffers = new Map<number, RingBuffer<TelemetryFrame>>();
  private readonly agentOwners = new Map<number, number>();
  private readonly lastPersisted = new Map<number, number>();
  private readonly metricAlerts = new Map<string, MetricAlertState>();
  private readonly viewers = new Map<LiveSocket, number>();

  constructor(
    private readonly db: AppDatabase,
    private readonly notifier: NotifierService
  ) {}

  addViewer(socket: LiveSocket, userId: number): void {
    this.viewers.set(socket, userId);
    const snapshot: Record<number, TelemetryFrame[]> = {};
    for (const [id, buf] of this.buffers) {
      if (this.agentOwners.get(id) === userId) {
        snapshot[id] = buf.values().slice(-120);
      }
    }
    this.safeSend(socket, { kind: "snapshot", agents: snapshot });
  }

  removeViewer(socket: LiveSocket): void {
    this.viewers.delete(socket);
  }

  evictAgent(agentId: number): void {
    this.buffers.delete(agentId);
    this.agentOwners.delete(agentId);
    this.lastPersisted.delete(agentId);
    this.metricAlerts.delete(`${agentId}:cpu`);
    this.metricAlerts.delete(`${agentId}:memory`);
    this.metricAlerts.delete(`${agentId}:disk`);
  }

  stats(): { viewerCount: number; bufferedAgents: number } {
    for (const [viewer] of this.viewers) {
      if (viewer.readyState !== 1) this.viewers.delete(viewer);
    }
    return { viewerCount: this.viewers.size, bufferedAgents: this.buffers.size };
  }

  getLiveSeries(agentId: number, limit = 300): TelemetryFrame[] {
    const buf = this.buffers.get(agentId);
    if (!buf) return [];
    return buf.values().slice(-limit);
  }

  getLatest(agentId: number): TelemetryFrame | undefined {
    return this.buffers.get(agentId)?.latest();
  }

  broadcastToUser(ownerId: number, event: ServerLiveEvent): void {
    const payload = JSON.stringify(event);
    for (const [viewer, viewerUserId] of this.viewers) {
      if (viewer.readyState !== 1) {
        this.viewers.delete(viewer);
        continue;
      }
      if (viewerUserId !== ownerId) continue;
      try {
        viewer.send(payload);
      } catch {
        this.viewers.delete(viewer);
      }
    }
  }

  ingestFrame(agentId: number, ownerId: number, agentName: string, frame: TelemetryFrame, remoteIp?: string): void {
    let buf = this.buffers.get(agentId);
    if (!buf) {
      buf = new RingBuffer<TelemetryFrame>(MAX_RING_FRAMES);
      this.buffers.set(agentId, buf);
    }
    this.agentOwners.set(agentId, ownerId);
    buf.push(frame);

    const nowIso = new Date(frame.ts).toISOString();
    const prev = this.db.get<{ status: string; hostname: string }>(
      "SELECT status, hostname FROM agents WHERE id = ?",
      agentId
    );
    const becameActive = prev?.status === "inactive";

    this.db.run(
      `UPDATE agents
       SET status = 'active',
           status_changed_at = CASE WHEN status != 'active' THEN ? ELSE status_changed_at END,
           hostname = COALESCE(NULLIF(?, ''), hostname),
           os = COALESCE(NULLIF(?, ''), os),
           version = COALESCE(NULLIF(?, ''), version),
           ip_addresses_json = CASE WHEN ? != '' THEN ? ELSE ip_addresses_json END,
           public_ip = COALESCE(NULLIF(?, ''), public_ip),
           interval_sec = ?,
           boot_time = CASE WHEN ? > 0 THEN ? ELSE boot_time END,
           uptime = CASE WHEN ? > 0 THEN ? ELSE uptime END,
           last_seen = ?,
           updated_at = ?
       WHERE id = ?`,
      nowIso,
      frame.hostname ?? "",
      frame.os ?? "",
      frame.version ?? "",
      frame.ipAddresses?.length ? "1" : "",
      JSON.stringify(frame.ipAddresses ?? []),
      remoteIp && !isPrivateOrLoopbackIp(remoteIp) ? remoteIp : "",
      frame.intervalSec,
      frame.bootTime ?? 0,
      frame.bootTime ?? 0,
      frame.uptime ?? 0,
      frame.uptime ?? 0,
      nowIso,
      nowIso,
      agentId
    );

    const lastWrite = this.lastPersisted.get(agentId) ?? 0;
    if (frame.ts - lastWrite >= PERSIST_INTERVAL_MS || lastWrite === 0) {
      this.lastPersisted.set(agentId, frame.ts);
      this.db.run(
        `INSERT INTO agent_metrics_24h
         (agent_id, recorded_at, cpu_usage, cpu_cores, cpu_model, mem_total, mem_used, mem_free, mem_usage_rate, load_1, load_5, load_15, rx_rate, tx_rate, disks_json, networks_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        agentId,
        nowIso,
        frame.cpuUsage,
        frame.cpuCores,
        frame.cpuModel,
        frame.memTotal,
        frame.memUsed,
        frame.memFree,
        frame.memUsageRate,
        frame.load1,
        frame.load5,
        frame.load15,
        frame.rxRate,
        frame.txRate,
        JSON.stringify(frame.disks),
        JSON.stringify(frame.networks)
      );
    }

    this.broadcastToUser(ownerId, { kind: "telemetry", agentId, frame });

    const rules = this.notifier.resolveAgentRules(ownerId, agentId);
    if (!rules || rules.channels.length === 0) return;

    if (becameActive && rules.onRecovery) {
      void this.notifier.dispatch(ownerId, "agent", agentId, rules.channels, {
        name: agentName,
        hostname: frame.hostname || prev?.hostname || agentName,
        status: "online",
        details: "Agent connection recovered",
        time: nowIso,
      });
    }

    const disk = computeDiskSummary(frame.disks);
    const cooldownMs = Math.max(30_000, (rules.cooldownSec ?? 300) * 1000);
    const nowMs = Date.now();
    const hostname = frame.hostname || prev?.hostname || agentName;

    const checks: Array<{ key: "cpu" | "memory" | "disk"; label: string; enabled: boolean; value: number; threshold: number }> = [
      { key: "cpu", label: "CPU", enabled: rules.onCpu, value: frame.cpuUsage, threshold: rules.cpuThreshold },
      { key: "memory", label: "Memory", enabled: rules.onMemory, value: frame.memUsageRate, threshold: rules.memoryThreshold },
      { key: "disk", label: "Disk", enabled: rules.onDisk && disk.total > 0, value: disk.percent, threshold: rules.diskThreshold },
    ];

    for (const item of checks) {
      const stateKey = `${agentId}:${item.key}`;
      if (!item.enabled) {
        this.metricAlerts.delete(stateKey);
        continue;
      }
      const state = this.metricAlerts.get(stateKey) ?? { active: false, lastSentAt: 0 };
      if (item.value >= item.threshold) {
        if (!state.active || nowMs - state.lastSentAt >= cooldownMs) {
          this.metricAlerts.set(stateKey, { active: true, lastSentAt: nowMs });
          void this.notifier.dispatch(ownerId, "agent", agentId, rules.channels, {
            name: agentName,
            hostname,
            status: `${item.key}_threshold_exceeded`,
            details: `${item.label} ${item.value.toFixed(1)}% >= ${item.threshold}%`,
            time: nowIso,
          });
        }
      } else if (state.active && item.value <= Math.max(0, item.threshold - RECOVERY_HYSTERESIS_PCT)) {
        this.metricAlerts.set(stateKey, { active: false, lastSentAt: nowMs });
        if (rules.onRecovery) {
          void this.notifier.dispatch(ownerId, "agent", agentId, rules.channels, {
            name: agentName,
            hostname,
            status: `${item.key}_recovered`,
            details: `${item.label} recovered to ${item.value.toFixed(1)}% (threshold ${item.threshold}%)`,
            time: nowIso,
          });
        }
      }
    }

    if (this.metricAlerts.size > 1024) {
      for (const [k, st] of this.metricAlerts) {
        if (!st.active && nowMs - st.lastSentAt >= cooldownMs) this.metricAlerts.delete(k);
      }
    }
  }

  private safeSend(socket: LiveSocket, event: ServerLiveEvent): void {
    if (socket.readyState !== 1) return;
    try {
      socket.send(JSON.stringify(event));
    } catch {
      this.viewers.delete(socket);
    }
  }
}
