import crypto from "node:crypto";
import { AGENT_TOKEN_PREFIX, type UserRole } from "../../../shared/contracts";

export interface JwtClaims {
  readonly sub: number;
  readonly username: string;
  readonly role: UserRole;
  readonly sv: string;
  readonly exp: number;
}

const b64u = (input: Buffer | string) => Buffer.from(input).toString("base64url");
const REGISTRATION_TTL_MS = 24 * 60 * 60 * 1000;

export function signJwt(payload: Omit<JwtClaims, "exp">, secret: string, ttlSec = 7 * 86400): string {
  const header = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  const sig = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token: string, secret: string): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<JwtClaims>;
    if (
      typeof parsed.sub !== "number" ||
      typeof parsed.username !== "string" ||
      (parsed.role !== "admin" && parsed.role !== "user") ||
      typeof parsed.sv !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed as JwtClaims;
  } catch {
    return null;
  }
}

export function generateAgentRegistrationToken(agentSecret: string): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  const base = `${AGENT_TOKEN_PREFIX}${Date.now().toString(36)}_${nonce}`;
  const sig = crypto.createHmac("sha256", agentSecret).update(base).digest("hex");
  return `${base}.${sig}`;
}

export function verifyAgentRegistrationToken(token: string, agentSecret: string): { valid: boolean; reason?: string } {
  const pattern = new RegExp(`^(${AGENT_TOKEN_PREFIX}([0-9a-z]{1,11})_[0-9a-f]{32})\\.([0-9a-f]{64})$`);
  const match = pattern.exec(token);
  if (!match) return { valid: false, reason: "Invalid token format" };

  const [, base, tsStr, sigHex] = match;
  const expected = crypto.createHmac("sha256", agentSecret).update(base).digest();
  const actual = Buffer.from(sigHex, "hex");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return { valid: false, reason: "Invalid token signature" };
  }

  const age = Date.now() - parseInt(tsStr, 36);
  if (age < 0 || age >= REGISTRATION_TTL_MS) {
    return { valid: false, reason: "Registration token expired" };
  }
  return { valid: true };
}
