import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Globe, Radar, Server, ShieldAlert } from "lucide-react";
import type { TelemetryFrame } from "@shared/contracts";
import { formatMs, formatRate, formatUptime } from "@shared/format";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Card, StatCard } from "@/components/ui";
import { EarthGlobe, SparklineChart } from "@/components/Charts";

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
  const { t, liveFrames, liveRevision } = useApp();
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
          sub="Sub-ms high-concurrency probe"
          icon={<Globe className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label={t("dash.agentsOnline")}
          value={`${agentsOnline} / ${data?.agents.length ?? 0}`}
          sub="1s WebSocket telemetry"
          icon={<Server className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label={t("dash.attacks24h")}
          value={data?.security.totalHits ?? 0}
          sub={`${data?.security.uniqueIps ?? 0} source IPs · ${data?.security.criticalHigh ?? 0} high/crit`}
          icon={<ShieldAlert className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          label={t("dash.publicPorts")}
          value={data?.ports.publicOpen ?? 0}
          sub={`${data?.ports.highRisk ?? 0} high-risk / ${data?.ports.total ?? 0} total`}
          icon={<Radar className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col justify-between">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">{t("dash.globeTitle")}</h2>
            <Badge tone="sky">{data?.agents.length ?? 0} Nodes</Badge>
          </div>
          <EarthGlobe pins={pins} />
          <div className="mt-3 flex flex-wrap gap-2">
            {(data?.agents ?? []).slice(0, 6).map((a) => (
              <Link key={a.id} to={`/agents/${a.id}`}>
                <Badge tone={a.status === "active" ? "emerald" : "rose"}>
                  {a.name} {a.geo?.city ? `· ${a.geo.city}` : ""}
                </Badge>
              </Link>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">{t("dash.liveHosts")}</h2>
            <Link to="/agents" className="inline-flex items-center gap-1 text-xs font-medium text-sky-500 hover:underline">
              {t("nav.agents")} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {!data?.agents.length ? (
            <div className="py-10 text-center text-sm text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {data.agents.map((agent) => {
                const frames = liveFrames[agent.id] ?? (agent.latest ? [agent.latest] : []);
                const latest = frames[frames.length - 1];
                return (
                  <Link
                    key={agent.id}
                    to={`/agents/${agent.id}`}
                    className="rounded-xl border border-slate-200/80 p-4 transition hover:border-sky-500/50 dark:border-slate-800"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <div>
                        <div className="font-semibold">{agent.name}</div>
                        <div className="text-xs text-slate-500">
                          {agent.publicIp || agent.hostname} · {formatUptime(latest?.uptime ?? agent.uptime)}
                        </div>
                      </div>
                      <Badge tone={agent.status === "active" ? "emerald" : "rose"}>{agent.status}</Badge>
                    </div>
                    <div className="h-16">
                      <SparklineChart values={frames.slice(-45).map((f) => f.cpuUsage)} color="#38bdf8" height={64} />
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-500">
                      <div>CPU: <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{latest ? `${latest.cpuUsage.toFixed(1)}%` : "-"}</span></div>
                      <div>MEM: <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{latest ? `${latest.memUsageRate.toFixed(1)}%` : "-"}</span></div>
                      <div>NET: <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{latest ? formatRate(latest.rxRate + latest.txRate) : "-"}</span></div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">{t("dash.siteStatus")}</h2>
          <Link to="/monitors" className="inline-flex items-center gap-1 text-xs font-medium text-sky-500 hover:underline">
            {t("nav.monitors")} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {!data?.monitors.length ? (
          <div className="py-8 text-center text-sm text-slate-400">{t("common.empty")}</div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {data.monitors.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-xl border border-slate-200/80 px-4 py-3 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.name}</div>
                  <div className="truncate text-xs text-slate-500">{m.url}</div>
                </div>
                <div className="ml-3 flex shrink-0 items-center gap-2">
                  <span className="font-mono text-xs text-slate-500">{formatMs(m.responseMs)}</span>
                  <Badge tone={m.status === "up" ? "emerald" : m.status === "down" ? "rose" : "amber"}>{m.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
