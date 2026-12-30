import type { AgentGeo } from "../../../shared/contracts";
import { isPrivateOrLoopbackIp, normalizeCountryCode } from "../../../shared/geo";
import type { AppDatabase } from "../db/sqlite";

const MAX_GEO_CACHE = 512;
const GEO_TIMEOUT_MS = 2500;
const geoCache = new Map<string, AgentGeo | null>();

function isDocumentationTestIp(ip: string): boolean {
  return ip.startsWith("192.0.2.") || ip.startsWith("198.51.100.") || ip.startsWith("203.0.113.");
}

export async function lookupPublicIpGeo(ip: string): Promise<AgentGeo | null> {
  const cleaned = ip.trim().replace(/^::ffff:/, "");
  if (!cleaned || isPrivateOrLoopbackIp(cleaned) || isDocumentationTestIp(cleaned)) {
    return null;
  }
  if (geoCache.has(cleaned)) {
    return geoCache.get(cleaned) ?? null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS);
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(cleaned)}`, {
      headers: { Accept: "application/json", "User-Agent": "Nebula-probe/2.0" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      success?: boolean;
      country_code?: string;
      region?: string;
      city?: string;
      latitude?: number;
      longitude?: number;
    };
    const country = normalizeCountryCode(data.country_code);
    if (!data.success || !country) {
      cacheGeo(cleaned, null);
      return null;
    }
    const geo: AgentGeo = {
      country,
      region: String(data.region ?? "").slice(0, 64),
      city: String(data.city ?? "").slice(0, 64),
      lat: typeof data.latitude === "number" ? data.latitude : undefined,
      lon: typeof data.longitude === "number" ? data.longitude : undefined,
      ip: cleaned,
    };
    cacheGeo(cleaned, geo);
    return geo;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cacheGeo(ip: string, geo: AgentGeo | null): void {
  geoCache.delete(ip);
  geoCache.set(ip, geo);
  if (geoCache.size > MAX_GEO_CACHE) {
    const oldest = geoCache.keys().next().value;
    if (oldest !== undefined) geoCache.delete(oldest);
  }
}

export function enrichAgentGeoInBackground(db: AppDatabase, agentId: number, publicIp: string): void {
  const cleaned = publicIp.trim().replace(/^::ffff:/, "");
  if (!cleaned || isPrivateOrLoopbackIp(cleaned) || isDocumentationTestIp(cleaned)) return;

  const row = db.get<{ geo_json: string | null }>("SELECT geo_json FROM agents WHERE id = ?", agentId);
  if (row?.geo_json) return;

  void lookupPublicIpGeo(cleaned).then((geo) => {
    if (!geo) return;
    try {
      db.run(
        "UPDATE agents SET geo_json = COALESCE(geo_json, ?), updated_at = ? WHERE id = ?",
        JSON.stringify(geo),
        new Date().toISOString(),
        agentId
      );
    } catch {
      // Ignore if DB closed during shutdown/tests
    }
  });
}
