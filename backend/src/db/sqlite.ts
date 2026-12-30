import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import bcrypt from "bcryptjs";
import { DEFAULT_TEMPLATES } from "../../../shared/notifications";
import { WEB_ATTACK_RULES } from "../../../shared/security";

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS monitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'GET',
  interval_sec INTEGER NOT NULL DEFAULT 10 CHECK (interval_sec >= 1 AND interval_sec <= 86400),
  timeout_sec INTEGER NOT NULL DEFAULT 10 CHECK (timeout_sec >= 1 AND timeout_sec <= 120),
  expected_status INTEGER NOT NULL DEFAULT 200,
  headers_json TEXT NOT NULL DEFAULT '{}',
  body TEXT NOT NULL DEFAULT '',
  remark TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('up', 'down', 'pending')),
  response_ms REAL NOT NULL DEFAULT 0,
  last_checked TEXT,
  last_status_code INTEGER,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS monitor_history_24h (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('up', 'down')),
  response_ms REAL NOT NULL DEFAULT 0,
  status_code INTEGER,
  error TEXT,
  checked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_monitor_hist_mid_ts ON monitor_history_24h(monitor_id, checked_at);

CREATE TABLE IF NOT EXISTS monitor_daily_stats (
  monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  total_checks INTEGER NOT NULL DEFAULT 0,
  up_checks INTEGER NOT NULL DEFAULT 0,
  down_checks INTEGER NOT NULL DEFAULT 0,
  avg_ms REAL NOT NULL DEFAULT 0,
  min_ms REAL NOT NULL DEFAULT 0,
  max_ms REAL NOT NULL DEFAULT 0,
  availability REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (monitor_id, date)
);

CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive')),
  status_changed_at TEXT,
  hostname TEXT NOT NULL DEFAULT '',
  ip_addresses_json TEXT NOT NULL DEFAULT '[]',
  public_ip TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  interval_sec INTEGER NOT NULL DEFAULT 1 CHECK (interval_sec >= 1),
  boot_time INTEGER NOT NULL DEFAULT 0,
  uptime INTEGER NOT NULL DEFAULT 0,
  group_name TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  remark TEXT NOT NULL DEFAULT '',
  geo_json TEXT,
  renewal_json TEXT,
  traffic_json TEXT,
  last_seen TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_metrics_24h (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  recorded_at TEXT NOT NULL,
  cpu_usage REAL NOT NULL DEFAULT 0,
  cpu_cores INTEGER NOT NULL DEFAULT 1,
  cpu_model TEXT NOT NULL DEFAULT '',
  mem_total INTEGER NOT NULL DEFAULT 0,
  mem_used INTEGER NOT NULL DEFAULT 0,
  mem_free INTEGER NOT NULL DEFAULT 0,
  mem_usage_rate REAL NOT NULL DEFAULT 0,
  load_1 REAL NOT NULL DEFAULT 0,
  load_5 REAL NOT NULL DEFAULT 0,
  load_15 REAL NOT NULL DEFAULT 0,
  rx_rate REAL NOT NULL DEFAULT 0,
  tx_rate REAL NOT NULL DEFAULT 0,
  disks_json TEXT NOT NULL DEFAULT '[]',
  networks_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_agent_metrics_aid_ts ON agent_metrics_24h(agent_id, recorded_at);

CREATE TABLE IF NOT EXISTS agent_ports (
  agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  port INTEGER NOT NULL CHECK (port >= 1 AND port <= 65535),
  protocol TEXT NOT NULL CHECK (protocol IN ('tcp', 'udp')),
  bind_address TEXT NOT NULL,
  process_name TEXT NOT NULL DEFAULT '',
  pid INTEGER NOT NULL DEFAULT 0,
  exposure TEXT NOT NULL DEFAULT 'unknown' CHECK (exposure IN ('public_open', 'public_filtered', 'local_only', 'unknown')),
  service_name TEXT NOT NULL DEFAULT '',
  risk TEXT NOT NULL DEFAULT 'low' CHECK (risk IN ('low', 'medium', 'high', 'critical')),
  external_latency_ms REAL,
  external_checked_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (agent_id, port, protocol)
);

CREATE TABLE IF NOT EXISTS security_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  source_ip TEXT NOT NULL,
  attack_type TEXT NOT NULL CHECK (attack_type IN ('cc_flood', 'sqli', 'xss', 'path_traversal', 'sensitive_scan', 'malicious_bot')),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  target_host TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'GET',
  status_code INTEGER NOT NULL DEFAULT 0,
  user_agent TEXT NOT NULL DEFAULT '',
  rule_name TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  sample TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sec_events_ts ON security_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_sec_events_agent_type ON security_events(agent_id, attack_type);

CREATE TABLE IF NOT EXISTS status_page_config (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Nebula-probe Status',
  description TEXT NOT NULL DEFAULT 'Real-time service & infrastructure health',
  logo_url TEXT NOT NULL DEFAULT '',
  custom_css TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS status_page_monitors (
  config_id INTEGER NOT NULL REFERENCES status_page_config(id) ON DELETE CASCADE,
  monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  PRIMARY KEY (config_id, monitor_id)
);

CREATE TABLE IF NOT EXISTS status_page_agents (
  config_id INTEGER NOT NULL REFERENCES status_page_config(id) ON DELETE CASCADE,
  agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  PRIMARY KEY (config_id, agent_id)
);

CREATE TABLE IF NOT EXISTS notification_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('resend', 'telegram', 'feishu', 'wecom')),
  config_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('monitor', 'agent', 'security', 'ports')),
  subject TEXT NOT NULL,
  content TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_rules (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope IN ('global_monitor', 'global_agent', 'monitor', 'agent')),
  target_id INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'custom' CHECK (mode IN ('inherit', 'off', 'custom')),
  rules_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, scope, target_id)
);

CREATE TABLE IF NOT EXISTS notification_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  target_id INTEGER,
  channel_id INTEGER REFERENCES notification_channels(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  subject TEXT NOT NULL,
  content TEXT NOT NULL,
  error TEXT,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notify_hist_ts ON notification_history(sent_at DESC);

CREATE TABLE IF NOT EXISTS security_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  attack_type TEXT NOT NULL CHECK (attack_type IN ('sqli', 'xss', 'path_traversal', 'sensitive_scan', 'malicious_bot')),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  target TEXT NOT NULL CHECK (target IN ('path', 'ua')),
  pattern TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  is_builtin INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
  updated_at TEXT NOT NULL
);
`;

export const BACKUP_CORE_TABLES = [
  "users",
  "settings",
  "monitors",
  "agents",
  "agent_ports",
  "status_page_config",
  "status_page_monitors",
  "status_page_agents",
  "notification_channels",
  "notification_templates",
  "notification_rules",
  "security_rules",
] as const;

export const BACKUP_HISTORY_TABLES = [
  "monitor_history_24h",
  "monitor_daily_stats",
  "agent_metrics_24h",
  "security_events",
  "notification_history",
] as const;

export class AppDatabase {
  public readonly raw: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.raw = new DatabaseSync(dbPath);
    this.raw.exec(SCHEMA_SQL);
    this.seed();
  }

  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.raw.prepare(sql).get(...params) as T | undefined;
  }

  all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.raw.prepare(sql).all(...params) as T[];
  }

  run(sql: string, ...params: SQLInputValue[]) {
    return this.raw.prepare(sql).run(...params);
  }

  transaction<T>(fn: () => T): T {
    this.raw.exec("BEGIN");
    try {
      const result = fn();
      this.raw.exec("COMMIT");
      return result;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }

  getSetting(key: string): string | null {
    const row = this.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.run(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      value
    );
  }

  close(): void {
    this.raw.close();
  }

  private seed(): void {
    const now = new Date().toISOString();
    const admin = this.get<{ id: number }>("SELECT id FROM users WHERE username = 'admin'");
    let adminId = admin?.id;
    if (!adminId) {
      const hash = bcrypt.hashSync("admin123", 10);
      const inserted = this.run(
        "INSERT INTO users (username, password, email, role, created_at, updated_at) VALUES ('admin', ?, NULL, 'admin', ?, ?)",
        hash,
        now,
        now
      );
      adminId = Number(inserted.lastInsertRowid);
    }

    if (!this.getSetting("allow_new_user_registration")) {
      this.setSetting("allow_new_user_registration", "false");
    }
    if (!this.getSetting("session_version")) {
      this.setSetting("session_version", crypto.randomUUID());
    }

    const existingTemplates = this.get<{ c: number }>("SELECT COUNT(*) AS c FROM notification_templates")?.c ?? 0;
    if (existingTemplates === 0) {
      for (const tpl of DEFAULT_TEMPLATES) {
        this.run(
          "INSERT INTO notification_templates (user_id, name, type, subject, content, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
          adminId,
          tpl.name,
          tpl.type,
          tpl.subject,
          tpl.content,
          now,
          now
        );
      }
    }

    this.run(
      "INSERT OR IGNORE INTO status_page_config (user_id, title, description, logo_url, custom_css, updated_at) VALUES (?, 'Nebula-probe Status', 'Real-time service & infrastructure health', '', '', ?)",
      adminId,
      now
    );

    this.run(
      "INSERT OR IGNORE INTO notification_rules (user_id, scope, target_id, mode, rules_json, updated_at) VALUES (?, 'global_monitor', 0, 'custom', ?, ?)",
      adminId,
      JSON.stringify({ enabled: false, onDown: true, onRecovery: true, channels: [] }),
      now
    );

    this.run(
      "INSERT OR IGNORE INTO notification_rules (user_id, scope, target_id, mode, rules_json, updated_at) VALUES (?, 'global_agent', 0, 'custom', ?, ?)",
      adminId,
      JSON.stringify({
        enabled: false,
        onOffline: true,
        onRecovery: true,
        onCpu: true,
        cpuThreshold: 85,
        onMemory: true,
        memoryThreshold: 85,
        onDisk: true,
        diskThreshold: 90,
        cooldownSec: 300,
        onSecurity: true,
        onPortChange: true,
        channels: [],
      }),
      now
    );

    if (!this.getSetting("security_policy")) {
      this.setSetting("security_policy", JSON.stringify({ ccWindowSec: 10, ccThreshold: 60, ipWhitelist: [] }));
    }

    const builtinRuleNames: Record<string, string> = {
      "sqli-union-or-sleep": "SQL 注入特征（UNION / SLEEP / OR 恒真）",
      "xss-script-event": "XSS 跨站脚本（Script / 事件注入）",
      "path-traversal-etc": "路径穿越与系统文件读取",
      "sensitive-config-scan": "敏感配置与后台路径探测",
      "malicious-scanner-ua": "常见漏洞扫描器 User-Agent",
    };
    for (const r of WEB_ATTACK_RULES) {
      this.run(
        `INSERT OR IGNORE INTO security_rules (rule_key, name, attack_type, severity, target, pattern, enabled, is_builtin, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)`,
        r.id,
        builtinRuleNames[r.id] ?? r.id,
        r.attackType,
        r.severity,
        r.target,
        r.pattern.source,
        now
      );
    }
  }
}
