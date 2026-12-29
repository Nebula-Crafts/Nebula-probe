import { performance } from "node:perf_hooks";
import type { MonitorStatus } from "../../../shared/contracts";
import type { AppDatabase } from "../db/sqlite";
import type { NotifierService } from "./notifier";
import type { TelemetryHub } from "./telemetryHub";

export interface MonitorRow {
  id: number;
  name: string;
  url: string;
  method: string;
  interval_sec: number;
  timeout_sec: number;
  expected_status: number;
  headers_json: string;
  body: string;
  created_by: number;
  active: number;
  status: MonitorStatus;
  last_checked: string | null;
}

export interface ProbeOutcome {
  readonly status: "up" | "down";
  readonly responseMs: number;
  readonly statusCode: number | null;
  readonly error: string | null;
  readonly checkedAt: string;
}

export class ProbeScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private housekeepingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly inFlight = new Set<number>();
  private readonly retryCounts = new Map<number, number>();
  private readonly nextRunAt = new Map<number, number>();
  private activeProbes = 0;
  private readonly queue: Array<() => void> = [];

  constructor(
    private readonly db: AppDatabase,
    private readonly hub: TelemetryHub,
    private readonly notifier: NotifierService,
    private readonly concurrency: number,
    private readonly tickMs: number
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.tickMs);
    this.housekeepingTimer = setInterval(() => this.runHousekeeping(), 15_000);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.housekeepingTimer) clearInterval(this.housekeepingTimer);
    this.timer = null;
    this.housekeepingTimer = null;
  }

  async checkNow(monitorId: number): Promise<ProbeOutcome | null> {
    const monitor = this.db.get<MonitorRow>("SELECT * FROM monitors WHERE id = ?", monitorId);
    if (!monitor) return null;
    return this.executeProbe(monitor, true);
  }

  private async tick(): Promise<void> {
    const now = Date.now();
    const monitors = this.db.all<MonitorRow>("SELECT * FROM monitors WHERE active = 1");
    for (const m of monitors) {
      if (this.inFlight.has(m.id)) continue;
      const due = this.nextRunAt.get(m.id) ?? (m.last_checked ? Date.parse(m.last_checked) + m.interval_sec * 1000 : 0);
      if (now >= due) {
        this.inFlight.add(m.id);
        this.nextRunAt.set(m.id, now + m.interval_sec * 1000);
        void this.executeProbe(m, false).finally(() => this.inFlight.delete(m.id));
      }
    }
  }

  private async acquire(): Promise<void> {
    if (this.activeProbes < this.concurrency) {
      this.activeProbes++;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) next();
    else this.activeProbes = Math.max(0, this.activeProbes - 1);
  }

  private async executeProbe(monitor: MonitorRow, manual: boolean): Promise<ProbeOutcome> {
    await this.acquire();
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), monitor.timeout_sec * 1000);

    let statusCode: number | null = null;
    let error: string | null = null;
    let responseMs = 0;

    try {
      const headers = JSON.parse(monitor.headers_json || "{}") as Record<string, string>;
      const res = await fetch(monitor.url, {
        method: monitor.method,
        headers,
        body: monitor.method === "GET" || monitor.method === "HEAD" ? undefined : monitor.body,
        signal: controller.signal,
      });
      responseMs = Math.round((performance.now() - start) * 100) / 100;
      await res.body?.cancel().catch(() => {});
      statusCode = res.status;
      const expected = monitor.expected_status;
      const ok = expected >= 1 && expected <= 5 ? Math.floor(statusCode / 100) === expected : statusCode === expected;
      if (!ok) error = `HTTP ${statusCode} (expected ${expected})`;
    } catch (err) {
      responseMs = Math.round((performance.now() - start) * 100) / 100;
      error = controller.signal.aborted
        ? `Timeout (${monitor.timeout_sec}s)`
        : err instanceof Error
          ? err.message
          : String(err);
    } finally {
      clearTimeout(timer);
      this.release();
    }

    const checkedAt = new Date().toISOString();
    const isUp = error === null;

    if (!manual && !isUp) {
      const retries = this.retryCounts.get(monitor.id) ?? 0;
      if (retries < 1 && monitor.status === "up") {
        this.retryCounts.set(monitor.id, retries + 1);
        this.nextRunAt.set(monitor.id, Date.now() + Math.min(3000, monitor.interval_sec * 1000));
        return { status: "down", responseMs, statusCode, error, checkedAt };
      }
    }
    this.retryCounts.delete(monitor.id);

    const status: "up" | "down" = isUp ? "up" : "down";
    const previousStatus = monitor.status;

    this.db.transaction(() => {
      this.db.run(
        `UPDATE monitors
         SET status = ?, response_ms = ?, last_checked = ?, last_status_code = ?, last_error = ?, updated_at = ?
         WHERE id = ?`,
        status,
        responseMs,
        checkedAt,
        statusCode,
        error,
        checkedAt,
        monitor.id
      );

      this.db.run(
        `INSERT INTO monitor_history_24h (monitor_id, status, response_ms, status_code, error, checked_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        monitor.id,
        status,
        responseMs,
        statusCode,
        error,
        checkedAt
      );

      const date = checkedAt.slice(0, 10);
      const upInc = status === "up" ? 1 : 0;
      const downInc = status === "down" ? 1 : 0;
      this.db.run(
        `INSERT INTO monitor_daily_stats (monitor_id, date, total_checks, up_checks, down_checks, avg_ms, min_ms, max_ms, availability)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(monitor_id, date) DO UPDATE SET
           total_checks = total_checks + 1,
           up_checks = up_checks + excluded.up_checks,
           down_checks = down_checks + excluded.down_checks,
           avg_ms = ROUND(((avg_ms * total_checks) + excluded.avg_ms) / (total_checks + 1), 2),
           min_ms = MIN(min_ms, excluded.min_ms),
           max_ms = MAX(max_ms, excluded.max_ms),
           availability = ROUND(((up_checks + excluded.up_checks) * 100.0) / (total_checks + 1), 2)`,
        monitor.id,
        date,
        upInc,
        downInc,
        responseMs,
        responseMs,
        responseMs,
        upInc * 100
      );
    });

    this.hub.broadcastToUser(monitor.created_by, { kind: "monitor", monitorId: monitor.id, status, responseMs, checkedAt });

    if ((previousStatus === "up" && status === "down") || (previousStatus === "down" && status === "up")) {
      const rules = this.notifier.resolveMonitorRules(monitor.created_by, monitor.id);
      if (rules && ((status === "down" && rules.onDown) || (status === "up" && rules.onRecovery))) {
        void this.notifier.dispatch(monitor.created_by, "monitor", monitor.id, rules.channels, {
          name: monitor.name,
          url: monitor.url,
          status,
          previous_status: previousStatus,
          response_time: `${responseMs} ms`,
          status_code: statusCode ?? "-",
          error: error ?? "None",
          time: checkedAt,
        });
      }
    }

    return { status, responseMs, statusCode, error, checkedAt };
  }

  private runHousekeeping(): void {
    const now = Date.now();
    const activeAgents = this.db.all<{ id: number; name: string; created_by: number; hostname: string; interval_sec: number; last_seen: string | null }>(
      "SELECT id, name, created_by, hostname, interval_sec, last_seen FROM agents WHERE status = 'active'"
    );
    for (const a of activeAgents) {
      const last = a.last_seen ? Date.parse(a.last_seen) : 0;
      const staleMs = Math.max(15_000, a.interval_sec * 5 * 1000);
      if (now - last > staleMs) {
        const nowIso = new Date(now).toISOString();
        this.db.run(
          "UPDATE agents SET status = 'inactive', status_changed_at = ?, updated_at = ? WHERE id = ? AND status = 'active'",
          nowIso,
          nowIso,
          a.id
        );
        const rules = this.notifier.resolveAgentRules(a.created_by, a.id);
        if (rules?.onOffline && rules.channels.length > 0) {
          void this.notifier.dispatch(a.created_by, "agent", a.id, rules.channels, {
            name: a.name,
            hostname: a.hostname || a.name,
            status: "offline",
            details: "Agent heartbeat timed out",
            time: nowIso,
          });
        }
      }
    }

    const cutoff24h = new Date(now - 24 * 3600_000).toISOString();
    const cutoff30d = new Date(now - 30 * 86_400_000).toISOString();
    this.db.run("DELETE FROM monitor_history_24h WHERE checked_at < ?", cutoff24h);
    this.db.run("DELETE FROM agent_metrics_24h WHERE recorded_at < ?", cutoff24h);
    this.db.run("DELETE FROM monitor_daily_stats WHERE date < ?", cutoff30d.slice(0, 10));
    this.db.run("DELETE FROM notification_history WHERE sent_at < ?", cutoff30d);
    this.db.run("DELETE FROM security_events WHERE occurred_at < ?", cutoff30d);
  }
}
