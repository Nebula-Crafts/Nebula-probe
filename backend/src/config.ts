import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface AppConfig {
  readonly port: number;
  readonly host: string;
  readonly dataDir: string;
  readonly dbPath: string;
  readonly jwtSecret: string;
  readonly agentSecret: string;
  readonly probeConcurrency: number;
  readonly probeTickMs: number;
  readonly staticDir: string;
}

interface PersistedSecrets {
  jwtSecret: string;
  agentSecret: string;
}

function loadOrCreateSecrets(dataDir: string, envJwt?: string, envAgent?: string): PersistedSecrets {
  if (envJwt && envAgent) {
    if (envJwt === envAgent) {
      throw new Error("JWT_SECRET and AGENT_SECRET must be distinct values");
    }
    return { jwtSecret: envJwt, agentSecret: envAgent };
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const secretsFile = path.join(dataDir, ".secrets.json");
  let saved: Partial<PersistedSecrets> = {};
  if (fs.existsSync(secretsFile)) {
    try {
      saved = JSON.parse(fs.readFileSync(secretsFile, "utf8")) as Partial<PersistedSecrets>;
    } catch {
      saved = {};
    }
  }

  const jwtSecret = envJwt || saved.jwtSecret || crypto.randomBytes(32).toString("hex");
  let agentSecret = envAgent || saved.agentSecret || crypto.randomBytes(32).toString("hex");
  if (agentSecret === jwtSecret) {
    agentSecret = crypto.randomBytes(32).toString("hex");
  }

  if (saved.jwtSecret !== jwtSecret || saved.agentSecret !== agentSecret) {
    fs.writeFileSync(secretsFile, JSON.stringify({ jwtSecret, agentSecret }, null, 2), { mode: 0o600 });
  }
  return { jwtSecret, agentSecret };
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? path.resolve(process.cwd(), "data"));
  const secrets = overrides.jwtSecret && overrides.agentSecret
    ? { jwtSecret: overrides.jwtSecret, agentSecret: overrides.agentSecret }
    : loadOrCreateSecrets(dataDir, process.env.JWT_SECRET, process.env.AGENT_SECRET);

  const staticCandidates = [
    path.resolve(process.cwd(), "frontend/dist"),
    path.resolve(process.cwd(), "../frontend/dist"),
  ];
  const staticDir = overrides.staticDir ?? staticCandidates.find((p) => fs.existsSync(p)) ?? staticCandidates[0];

  return Object.freeze({
    port: overrides.port ?? Number(process.env.PORT || 3000),
    host: overrides.host ?? (process.env.HOST || "0.0.0.0"),
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, "nebula-probe.db"),
    jwtSecret: secrets.jwtSecret,
    agentSecret: secrets.agentSecret,
    probeConcurrency: Math.max(1, overrides.probeConcurrency ?? Number(process.env.PROBE_CONCURRENCY || 50)),
    probeTickMs: Math.max(250, overrides.probeTickMs ?? Number(process.env.PROBE_TICK_MS || 1000)),
    staticDir,
  });
}
