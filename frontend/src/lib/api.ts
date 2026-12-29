import { BACKUP_MAGIC } from "@shared/contracts";

const TOKEN_KEY = "nebula:token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(url, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { message?: string } & T;
  if (!res.ok) {
    if (res.status === 401 && token) {
      setStoredToken(null);
      window.dispatchEvent(new Event("nebula:unauthorized"));
    }
    throw new ApiError(res.status, data.message || `HTTP ${res.status}`);
  }
  return data;
}

const enc = new TextEncoder();
const magicBytes = enc.encode(BACKUP_MAGIC);
const headerLen = magicBytes.length + 16 + 12;

async function deriveAesKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const raw = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt },
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptBackupBlob(payload: unknown, password: string): Promise<Blob> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: magicBytes },
    key,
    enc.encode(JSON.stringify(payload))
  );
  return new Blob([magicBytes, salt, iv, cipher], { type: "application/octet-stream" });
}

export async function decryptBackupFile(file: Blob, password: string): Promise<unknown> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length <= headerLen + 16 || !magicBytes.every((b, i) => bytes[i] === b)) {
    throw new Error("Invalid Nebula-probe backup file");
  }
  const salt = bytes.slice(magicBytes.length, magicBytes.length + 16);
  const iv = bytes.slice(magicBytes.length + 16, headerLen);
  const key = await deriveAesKey(password, salt);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: magicBytes },
    key,
    bytes.subarray(headerLen)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
