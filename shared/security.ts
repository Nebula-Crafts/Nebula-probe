import type { AttackSeverity, AttackType, PortExposure, SecurityEventInput } from "./contracts";

export const ATTACK_COLORS: Readonly<Record<AttackType, string>> = Object.freeze({
  sqli: "#f43f5e",
  cc_flood: "#fb923c",
  xss: "#c084fc",
  path_traversal: "#ec4899",
  sensitive_scan: "#f59e0b",
  malicious_bot: "#38bdf8",
});

export interface WebAttackRule {
  readonly id: string;
  readonly attackType: Exclude<AttackType, "cc_flood">;
  readonly severity: AttackSeverity;
  readonly target: "path" | "ua";
  readonly pattern: RegExp;
}

export const WEB_ATTACK_RULES: readonly WebAttackRule[] = Object.freeze([
  {
    id: "sqli-union-or-sleep",
    attackType: "sqli",
    severity: "critical",
    target: "path",
    pattern: /(?:\bunion\b[\s+%20]+(?:all[\s+%20]+)?\bselect\b|(?:%27|'|\b)\s*or\s+['"]?\d+['"]?\s*=\s*['"]?\d+|\bsleep\s*\(\s*\d+|\bbenchmark\s*\(|information_schema)/i,
  },
  {
    id: "xss-script-event",
    attackType: "xss",
    severity: "high",
    target: "path",
    pattern: /(?:<script\b|%3cscript\b|javascript:|on(?:error|load|mouseover|focus)\s*=|document\.cookie)/i,
  },
  {
    id: "path-traversal-etc",
    attackType: "path_traversal",
    severity: "high",
    target: "path",
    pattern: /(?:\.\.(?:\/|\\|%2f|%5c)|%2e%2e(?:\/|%2f)|\/etc\/(?:passwd|shadow)|\/proc\/self\/environ|win\.ini)/i,
  },
  {
    id: "sensitive-config-scan",
    attackType: "sensitive_scan",
    severity: "medium",
    target: "path",
    pattern: /(?:^|\/)(?:\.env(?:\.|$)|\.git\/|wp-login\.php|xmlrpc\.php|phpmyadmin|adminer\.php|actuator\/(?:env|heapdump)|config\.php\.bak|backup\.sql)/i,
  },
  {
    id: "malicious-scanner-ua",
    attackType: "malicious_bot",
    severity: "medium",
    target: "ua",
    pattern: /\b(?:sqlmap|nikto|nuclei|masscan|nmap|zgrab|dirsearch|gobuster|wpscan|acunetix|nessus|hydra|python-requests\/2\.\d+.*scan)\b/i,
  },
]);

export interface HighRiskPortSpec {
  readonly port: number;
  readonly service: string;
  readonly risk: AttackSeverity;
}

export const HIGH_RISK_PORT_TABLE: Readonly<Record<number, HighRiskPortSpec>> = Object.freeze({
  21: { port: 21, service: "FTP", risk: "high" },
  22: { port: 22, service: "SSH", risk: "medium" },
  23: { port: 23, service: "Telnet", risk: "critical" },
  445: { port: 445, service: "SMB", risk: "critical" },
  1433: { port: 1433, service: "MSSQL", risk: "high" },
  2375: { port: 2375, service: "Docker API", risk: "critical" },
  3306: { port: 3306, service: "MySQL", risk: "high" },
  3389: { port: 3389, service: "RDP", risk: "high" },
  5432: { port: 5432, service: "PostgreSQL", risk: "high" },
  6379: { port: 6379, service: "Redis", risk: "critical" },
  9200: { port: 9200, service: "Elasticsearch", risk: "high" },
  11211: { port: 11211, service: "Memcached", risk: "high" },
  27017: { port: 27017, service: "MongoDB", risk: "critical" },
});

export function isPublicBindAddress(bindAddress: string): boolean {
  const addr = bindAddress.trim().toLowerCase();
  if (addr === "0.0.0.0" || addr === "::" || addr === "*" || addr === "[::]") return true;
  if (addr.startsWith("127.") || addr === "::1" || addr === "localhost" || addr === "[::1]") return false;
  return true;
}

export function classifyPortRisk(port: number, exposure: PortExposure): { service: string; risk: AttackSeverity } {
  const known = HIGH_RISK_PORT_TABLE[port];
  if (exposure === "local_only") {
    return { service: known?.service ?? "", risk: "low" };
  }
  if (known) {
    return { service: known.service, risk: exposure === "public_open" ? known.risk : "low" };
  }
  return { service: "", risk: exposure === "public_open" ? "low" : "low" };
}

export interface ParsedAccessLog {
  readonly sourceIp: string;
  readonly method: string;
  readonly path: string;
  readonly statusCode: number;
  readonly userAgent: string;
  readonly targetHost: string;
}

const COMBINED_LOG_RE = /^(\S+)\s+\S+\s+\S+\s+\[[^\]]+\]\s+"([A-Z]+)\s+(\S+)\s+HTTP\/[\d.]+"\s+(\d{3})\s+\S+(?:\s+"[^"]*"\s+"([^"]*)")?/;

export function parseAccessLogLine(line: string, defaultHost = ""): ParsedAccessLog | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as {
        request?: { remote_ip?: string; client_ip?: string; method?: string; uri?: string; host?: string; headers?: Record<string, string[]> };
        status?: number;
      };
      const req = obj.request;
      const ip = req?.client_ip || req?.remote_ip;
      if (ip && req?.uri) {
        return {
          sourceIp: ip.split(":")[0],
          method: req.method || "GET",
          path: req.uri,
          statusCode: Number(obj.status ?? 0),
          userAgent: req.headers?.["User-Agent"]?.[0] ?? "",
          targetHost: req.host || defaultHost,
        };
      }
    } catch {
      return null;
    }
  }

  const m = COMBINED_LOG_RE.exec(trimmed);
  if (!m) return null;
  return {
    sourceIp: m[1],
    method: m[2],
    path: m[3],
    statusCode: Number(m[4]),
    userAgent: m[5] ?? "",
    targetHost: defaultHost,
  };
}

export function matchWebAttackRules(parsed: ParsedAccessLog): SecurityEventInput | null {
  let decodedPath = parsed.path;
  try {
    decodedPath = decodeURIComponent(parsed.path);
  } catch {
    decodedPath = parsed.path;
  }

  for (const rule of WEB_ATTACK_RULES) {
    const haystack = rule.target === "path" ? `${parsed.path} ${decodedPath}` : parsed.userAgent;
    if (rule.pattern.test(haystack)) {
      return {
        sourceIp: parsed.sourceIp,
        attackType: rule.attackType,
        severity: rule.severity,
        targetHost: parsed.targetHost,
        path: parsed.path.slice(0, 1024),
        method: parsed.method,
        statusCode: parsed.statusCode,
        userAgent: parsed.userAgent.slice(0, 512),
        ruleName: rule.id,
        hitCount: 1,
        sample: `${parsed.method} ${parsed.path}`.slice(0, 512),
        occurredAt: new Date().toISOString(),
      };
    }
  }
  return null;
}

export class CCRateTracker {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly windowMs = 10_000,
    private readonly threshold = 60,
    private readonly maxEntries = 4096
  ) {}

  size(): number {
    return this.buckets.size;
  }

  record(parsed: ParsedAccessLog, nowMs = Date.now()): SecurityEventInput | null {
    const cutoff = nowMs - this.windowMs;
    const prev = this.buckets.get(parsed.sourceIp) ?? [];
    const recent = prev.filter((t) => t > cutoff);
    recent.push(nowMs);
    this.buckets.delete(parsed.sourceIp);
    this.buckets.set(parsed.sourceIp, recent);

    if (this.buckets.size > this.maxEntries) {
      for (const [ip, times] of this.buckets) {
        if ((times[times.length - 1] ?? 0) <= cutoff) this.buckets.delete(ip);
      }
      while (this.buckets.size > this.maxEntries) {
        const oldest = this.buckets.keys().next().value;
        if (oldest === undefined) break;
        this.buckets.delete(oldest);
      }
    }

    if (recent.length === this.threshold || (recent.length > this.threshold && recent.length % this.threshold === 0)) {
      return {
        sourceIp: parsed.sourceIp,
        attackType: "cc_flood",
        severity: recent.length >= this.threshold * 3 ? "critical" : "high",
        targetHost: parsed.targetHost,
        path: parsed.path.slice(0, 1024),
        method: parsed.method,
        statusCode: parsed.statusCode,
        userAgent: parsed.userAgent.slice(0, 512),
        ruleName: `cc-rate-${this.threshold}-per-${Math.round(this.windowMs / 1000)}s`,
        hitCount: recent.length,
        sample: `${recent.length} req / ${Math.round(this.windowMs / 1000)}s -> ${parsed.path}`.slice(0, 512),
        occurredAt: new Date(nowMs).toISOString(),
      };
    }
    return null;
  }
}
