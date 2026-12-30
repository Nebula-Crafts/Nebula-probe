import { z } from "zod";

export const USER_ROLES = ["admin", "user"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const MONITOR_STATUSES = ["up", "down", "pending"] as const;
export type MonitorStatus = (typeof MONITOR_STATUSES)[number];

export const AGENT_STATUSES = ["active", "inactive"] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const TRAFFIC_MODES = ["sum", "upload", "download", "max"] as const;
export type TrafficMode = (typeof TRAFFIC_MODES)[number];

export const CHANNEL_TYPES = ["resend", "telegram", "feishu", "wecom"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const ATTACK_TYPES = [
  "cc_flood",
  "sqli",
  "xss",
  "path_traversal",
  "sensitive_scan",
  "malicious_bot",
] as const;
export type AttackType = (typeof ATTACK_TYPES)[number];

export const ATTACK_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type AttackSeverity = (typeof ATTACK_SEVERITIES)[number];

export const PORT_PROTOCOLS = ["tcp", "udp"] as const;
export type PortProtocol = (typeof PORT_PROTOCOLS)[number];

export const PORT_EXPOSURES = ["public_open", "public_filtered", "local_only", "unknown"] as const;
export type PortExposure = (typeof PORT_EXPOSURES)[number];

export const BACKUP_MODES = ["full", "compact"] as const;
export type BackupMode = (typeof BACKUP_MODES)[number];

export const BACKUP_MAGIC = "NebulaProbe:1\n";
export const AGENT_TOKEN_PREFIX = "nebula_";
export const CURRENCIES = ["USD", "CNY", "EUR", "HKD", "GBP", "JPY", "SGD"] as const;

export const diskMetricSchema = z.object({
  device: z.string().min(1),
  mount: z.string().min(1),
  total: z.number().nonnegative(),
  used: z.number().nonnegative(),
  free: z.number().nonnegative(),
  usageRate: z.number().min(0).max(100),
  fsType: z.string().default(""),
});
export type DiskMetric = z.infer<typeof diskMetricSchema>;

export const netMetricSchema = z.object({
  iface: z.string().min(1),
  bytesSent: z.number().nonnegative(),
  bytesRecv: z.number().nonnegative(),
  rxRate: z.number().nonnegative().default(0),
  txRate: z.number().nonnegative().default(0),
});
export type NetMetric = z.infer<typeof netMetricSchema>;

export const telemetryFrameSchema = z.object({
  ts: z.number().int().positive(),
  hostname: z.string().max(255).optional(),
  os: z.string().max(128).optional(),
  version: z.string().max(255).optional(),
  ipAddresses: z.array(z.string()).max(32).optional(),
  bootTime: z.number().int().nonnegative().optional(),
  uptime: z.number().int().nonnegative().optional(),
  intervalSec: z.number().int().min(1).max(3600).default(1),
  cpuUsage: z.number().min(0).max(100),
  cpuCores: z.number().int().min(1).max(1024),
  cpuModel: z.string().max(255).default(""),
  memTotal: z.number().nonnegative(),
  memUsed: z.number().nonnegative(),
  memFree: z.number().nonnegative(),
  memUsageRate: z.number().min(0).max(100),
  load1: z.number().nonnegative().default(0),
  load5: z.number().nonnegative().default(0),
  load15: z.number().nonnegative().default(0),
  rxRate: z.number().nonnegative().default(0),
  txRate: z.number().nonnegative().default(0),
  disks: z.array(diskMetricSchema).max(64).default([]),
  networks: z.array(netMetricSchema).max(64).default([]),
});
export type TelemetryFrame = z.infer<typeof telemetryFrameSchema>;

export const portInputSchema = z.object({
  port: z.number().int().min(1).max(65535),
  protocol: z.enum(PORT_PROTOCOLS),
  bindAddress: z.string().min(1).max(64),
  processName: z.string().max(128).default(""),
  pid: z.number().int().nonnegative().default(0),
});
export type PortInput = z.infer<typeof portInputSchema>;

export const securityEventInputSchema = z.object({
  sourceIp: z.string().min(3).max(64),
  attackType: z.enum(ATTACK_TYPES),
  severity: z.enum(ATTACK_SEVERITIES),
  targetHost: z.string().max(255).default(""),
  path: z.string().max(1024),
  method: z.string().max(16).default("GET"),
  statusCode: z.number().int().min(0).max(999).default(0),
  userAgent: z.string().max(512).default(""),
  ruleName: z.string().max(128),
  hitCount: z.number().int().min(1).default(1),
  sample: z.string().max(512).default(""),
  occurredAt: z.string().datetime().optional(),
});
export type SecurityEventInput = z.infer<typeof securityEventInputSchema>;

export const agentGeoSchema = z.object({
  country: z.string().max(8).default(""),
  region: z.string().max(64).default(""),
  city: z.string().max(64).default(""),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  ip: z.string().max(64).optional(),
});
export type AgentGeo = z.infer<typeof agentGeoSchema>;

export const renewalSchema = z.object({
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  provider: z.string().max(64).default(""),
  amount: z.number().nonnegative().nullable().default(null),
  currency: z.enum(CURRENCIES).default("USD"),
  months: z.number().int().min(1).max(120).nullable().default(null),
  auto: z.boolean().default(false),
});
export type Renewal = z.infer<typeof renewalSchema>;

export const trafficPlanSchema = z.object({
  quotaBytes: z.number().nonnegative().nullable().default(null),
  resetDay: z.number().int().min(1).max(28).default(1),
  mode: z.enum(TRAFFIC_MODES).default("sum"),
  interfaces: z.array(z.string().max(64)).max(32).default([]),
});
export type TrafficPlan = z.infer<typeof trafficPlanSchema>;

export const monitorInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().url().refine((u) => /^https?:\/\//i.test(u), "Only HTTP(S) URLs supported"),
  method: z.enum(HTTP_METHODS).default("GET"),
  intervalSec: z.number().int().min(1).max(86400).default(10),
  timeoutSec: z.number().int().min(1).max(120).default(10),
  expectedStatus: z.number().int().refine((v) => (v >= 1 && v <= 5) || (v >= 100 && v <= 599), "Invalid status"),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.string().max(16384).default(""),
  remark: z.string().max(500).default(""),
  active: z.boolean().default(true),
});
export type MonitorInput = z.infer<typeof monitorInputSchema>;

export const channelConfigSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("resend"),
    apiKey: z.string().min(1),
    from: z.string().email(),
    fromName: z.string().max(64).default("Nebula-probe"),
    to: z.array(z.string().email()).min(1).max(20),
  }),
  z.object({
    type: z.literal("telegram"),
    botToken: z.string().min(1),
    chatId: z.string().min(1),
  }),
  z.object({
    type: z.literal("feishu"),
    webhookUrl: z.string().url(),
    secret: z.string().optional(),
  }),
  z.object({
    type: z.literal("wecom"),
    webhookUrl: z.string().url(),
  }),
]);
export type ChannelConfig = z.infer<typeof channelConfigSchema>;

export const monitorAlertRuleSchema = z.object({
  enabled: z.boolean().default(false),
  onDown: z.boolean().default(true),
  onRecovery: z.boolean().default(true),
  channels: z.array(z.number().int().positive()).default([]),
});
export type MonitorAlertRule = z.infer<typeof monitorAlertRuleSchema>;

export const agentAlertRuleSchema = z.object({
  enabled: z.boolean().default(false),
  onOffline: z.boolean().default(true),
  onRecovery: z.boolean().default(true),
  onCpu: z.boolean().default(true),
  cpuThreshold: z.number().min(1).max(100).default(85),
  onMemory: z.boolean().default(true),
  memoryThreshold: z.number().min(1).max(100).default(85),
  onDisk: z.boolean().default(true),
  diskThreshold: z.number().min(1).max(100).default(90),
  cooldownSec: z.number().int().min(30).max(86400).default(300),
  onSecurity: z.boolean().default(true),
  onPortChange: z.boolean().default(true),
  channels: z.array(z.number().int().positive()).default([]),
});
export type AgentAlertRule = z.infer<typeof agentAlertRuleSchema>;

export const securityRuleInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  attackType: z.enum(["sqli", "xss", "path_traversal", "sensitive_scan", "malicious_bot"]),
  severity: z.enum(ATTACK_SEVERITIES),
  target: z.enum(["path", "ua"]),
  pattern: z.string().trim().min(2).max(512),
  enabled: z.boolean().default(true),
});
export type SecurityRuleInput = z.infer<typeof securityRuleInputSchema>;

export const securityPolicySchema = z.object({
  ccWindowSec: z.number().int().min(1).max(300).default(10),
  ccThreshold: z.number().int().min(5).max(10000).default(60),
  ipWhitelist: z.array(z.string().trim().min(1).max(64)).max(200).default([]),
});
export type SecurityPolicy = z.infer<typeof securityPolicySchema>;

export const alertOverrideSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("inherit") }),
  z.object({ mode: z.literal("off") }),
  z.object({ mode: z.literal("custom"), rules: z.union([monitorAlertRuleSchema, agentAlertRuleSchema]) }),
]);
export type AlertOverride = z.infer<typeof alertOverrideSchema>;

export const agentIngestPacketSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("telemetry"), frame: telemetryFrameSchema }),
  z.object({ kind: z.literal("ports"), ports: z.array(portInputSchema).max(512) }),
  z.object({ kind: z.literal("security"), events: z.array(securityEventInputSchema).min(1).max(200) }),
]);
export type AgentIngestPacket = z.infer<typeof agentIngestPacketSchema>;

export type ServerLiveEvent =
  | { kind: "snapshot"; agents: Record<number, TelemetryFrame[]> }
  | { kind: "telemetry"; agentId: number; frame: TelemetryFrame }
  | { kind: "monitor"; monitorId: number; status: MonitorStatus; responseMs: number; checkedAt: string }
  | { kind: "security"; agentId: number; count: number; latestType: AttackType }
  | { kind: "ports"; agentId: number; openPublicCount: number };
