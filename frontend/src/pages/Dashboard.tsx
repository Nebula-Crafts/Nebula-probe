import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Globe, Radar, Server, ShieldAlert } from "lucide-react";
import type { TelemetryFrame } from "@shared/contracts";
import { formatMs } from "@shared/format";
import { resolveHostCountryCode } from "@shared/geo";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Card, StatCard } from "@/components/ui";
import { EarthGlobe } from "@/components/Charts";
import { HostProbeCard } from "@/components/HostProbeCard";
import { CountryFlag } from "@/components/CountryFlag";

interface DashboardData {
  monitors: Array<{ id: number; name: string; url: string; status: string; responseMs: number; intervalSec: number }>;
  agents: Array<{
    id: number;
    name: string;
    status: string;
    hostname: string;
    publicIp: string;
    os: string;
    uptime: number;
    geo: { country?: string; city?: string; lat?: number; lon?: number } | null;
    latest: TelemetryFrame | null;
  }>;
  security: { totalHits: number; criticalHigh: number; uniqueIps: number };
  ports: { total: number; publicOpen: number; highRisk: number };
}

export default function Dashboard() {
  const { t, lang, liveFrames, liveRevision } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);

  const load = useCallback(() => {
    apiFetch<DashboardData>("/api/dashboard").then(setData).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [load, liveRevision]);

  const pins = useMemo(() => {
    if (!data) return [];
    return data.agents.map((a, idx) => ({
      id: a.id,
      name: a.name,
      lat: a.geo?.lat ?? 31.2 + idx * 8,
      lon: a.geo?.lon ?? 121.4 - idx * 35,
      online: a.status === "active",
    }));
  }, [data]);

  const monitorsUp = data?.monitors.filter((m) => m.status === "up").length ?? 0;
  const agentsOnline = data?.agents.filter((a) => a.status === "active").length ?? 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t("dash.monitorsUp")}
          value={`${monitorsUp} / ${data?.monitors.length ?? 0}`}
          sub={t("dash.monitorsSub")}
          icon={<Globe className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label={t("dash.agentsOnline")}
          value={`${agentsOnline} / ${data?.agents.length ?? 0}`}
          sub={t("dash.agentsSub")}
          icon={<Server className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label={t("dash.attacks24h")}
          value={data?.security.totalHits ?? 0}
          sub={`${data?.security.uniqueIps ?? 0} ${t("dash.sourceIps")} · ${data?.security.criticalHigh ?? 0} ${t("dash.highCrit")}`}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          label={t("dash.publicPorts")}
          value={data?.ports.publicOpen ?? 0}
          sub={`${data?.ports.highRisk ?? 0} ${t("dash.highRisk")} / ${data?.ports.total ?? 0} ${t("dash.total")}`}
          icon={<Radar className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col justify-between">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold tracking-tight">{t("dash.globeTitle")}</h2>
            <Badge tone="sky">
              {data?.agents.length ?? 0} {t("dash.nodesUnit")}
            </Badge>
          </div>
          <div className="my-1 rounded-xl border border-slate-200/60 bg-slate-950/[0.03] py-2 dark:border-white/[0.06] dark:bg-slate-950/60">
            <EarthGlobe pins={pins} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {(data?.agents ?? []).slice(0, 6).map((a) => (
              <Link key={a.id} to={`/agents/${a.id}`}>
                <Badge tone={a.status === "active" ? "emerald" : "rose"}>
                  <CountryFlag code={resolveHostCountryCode(a.geo, a.name)} lang={lang} className="h-3 w-[18px]" />
                  {a.name} {a.geo?.city ? `· ${a.geo.city}` : ""}
                </Badge>
              </Link>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold tracking-tight">{t("dash.liveHosts")}</h2>
            <Link to="/agents" className="inline-flex items-center gap-1 text-xs font-medium text-sky-500 hover:underline">
              {t("nav.agents")} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {!data?.agents.length ? (
            <div className="py-10 text-center text-sm text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {data.agents.map((agent) => (
                <HostProbeCard
                  key={agent.id}
                  host={agent}
                  frames={liveFrames[agent.id] ?? (agent.latest ? [agent.latest] : [])}
                  compact
                />
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold tracking-tight">{t("dash.siteStatus")}</h2>
          <Link to="/monitors" className="inline-flex items-center gap-1 text-xs font-medium text-sky-500 hover:underline">
            {t("nav.monitors")} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {!data?.monitors.length ? (
          <div className="py-8 text-center text-sm text-slate-400">{t("common.empty")}</div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {data.monitors.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 transition hover:border-sky-500/40 dark:border-white/[0.08] dark:bg-slate-950/50"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.name}</div>
                  <div className="truncate text-xs text-slate-500">{m.url}</div>
                </div>
                <div className="ml-3 flex shrink-0 items-center gap-2">
                  <span className="tabular-nums font-mono text-xs text-slate-500">{formatMs(m.responseMs)}</span>
                  <Badge tone={m.status === "up" ? "emerald" : m.status === "down" ? "rose" : "amber"}>
                    {m.status === "up" ? t("status.up") : m.status === "down" ? t("status.down") : t("status.pending")}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
