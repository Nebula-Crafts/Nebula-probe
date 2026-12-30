import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Cpu,
  Gauge,
  Globe,
  Languages,
  Monitor,
  Moon,
  Server,
  ShieldCheck,
  Sun,
} from "lucide-react";
import type { TrafficMode } from "@shared/contracts";
import {
  computeTrafficHealth,
  formatBytes,
  formatMs,
  formatOsLabel,
  formatRate,
  formatUptime,
} from "@shared/format";
import { getCountryDisplayName, resolveHostCountryCode } from "@shared/geo";
import { useApp } from "@/providers/appContext";
import { Badge, Card, MetricBar, RingGauge } from "@/components/ui";
import { CountryFlag } from "@/components/CountryFlag";
import type { I18nKey } from "@/lib/i18n";

interface PublicTelemetryPoint {
  ts: number;
  cpuUsage: number;
  cpuCores: number;
  memTotal: number;
  memUsed: number;
  memUsageRate: number;
  diskTotal: number;
  diskUsed: number;
  diskUsageRate: number;
  rxRate: number;
  txRate: number;
  netTotalRx: number;
  netTotalTx: number;
  uptime: number;
  load1: number;
}

interface PublicStatusPayload {
  title: string;
  description: string;
  logoUrl?: string;
  customCss?: string;
  monitors: Array<{
    id: number;
    name: string;
    url: string;
    status: string;
    response_ms: number;
    daily: Array<{ date: string; availability: number; avg_ms: number }>;
  }>;
  agents: Array<{
    id: number;
    name: string;
    status: string;
    os: string;
    uptime: number;
    geo: { country?: string; city?: string } | null;
    trafficPlan?: { quotaBytes: number | null; resetDay: number; mode: TrafficMode } | null;
    latest: PublicTelemetryPoint | null;
  }>;
}

export default function PublicStatus() {
  const { userId } = useParams();
  const { t, lang, setLang, dark, toggleTheme } = useApp();
  const [data, setData] = useState<PublicStatusPayload | null>(null);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");

  useEffect(() => {
    const load = () => {
      fetch(`/api/public/status/${userId}`)
        .then((r) => r.json())
        .then((res: { success: boolean; data?: PublicStatusPayload; message?: string }) => {
          if (res.success && res.data) {
            setData(res.data);
            setUpdatedAt(new Date().toLocaleTimeString());
          } else {
            setError(res.message || "Status page unavailable");
          }
        })
        .catch(() => setError("Failed to load status page"));
    };
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [userId]);

  if (error) return <div className="py-24 text-center text-rose-500">{error}</div>;
  if (!data) return <div className="py-24 text-center text-slate-400">{t("common.loading")}</div>;

  const allUp = data.monitors.every((m) => m.status === "up") && data.agents.every((a) => a.status === "active");

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.09),_transparent_52%)] bg-slate-50 px-4 py-10 text-slate-900 dark:bg-[#050814] dark:text-slate-100">
      {data.customCss && <style>{data.customCss}</style>}
      <div className="mx-auto max-w-5xl space-y-6">
        <div
          className={`status-hero relative overflow-hidden rounded-3xl border p-6 shadow-lg backdrop-blur-md ${
            allUp
              ? "border-emerald-500/30 bg-gradient-to-br from-emerald-500/12 via-white/90 to-sky-500/10 dark:from-emerald-500/15 dark:via-slate-900/85 dark:to-sky-500/10"
              : "border-amber-500/35 bg-gradient-to-br from-amber-500/12 via-white/90 to-rose-500/10 dark:from-amber-500/15 dark:via-slate-900/85 dark:to-rose-500/10"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src={data.logoUrl && /^https?:\/\/|^\//i.test(data.logoUrl) ? data.logoUrl : "/logo.svg"}
                alt={data.title}
                className="h-12 w-12 rounded-2xl object-cover shadow-md shadow-sky-500/20"
              />
              <div>
                <h1 className="text-2xl font-bold tracking-tight">{data.title}</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">{data.description}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex flex-col items-end gap-1.5">
                <Badge tone={allUp ? "emerald" : "amber"}>
                  <span className={`h-2 w-2 rounded-full ${allUp ? "animate-pulse bg-emerald-400" : "bg-amber-400"}`} />
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {allUp ? t("pub.allUp") : t("pub.degraded")}
                </Badge>
                {updatedAt && (
                  <span className="tabular-nums inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                    <Activity className="h-3 w-3 text-emerald-500" /> {t("pub.live")} · {updatedAt}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 border-l border-slate-200/70 pl-2 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setLang(lang === "zh" ? "en" : "zh")}
                  className="rounded-xl p-2 text-slate-500 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-white/10"
                >
                  <Languages className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="rounded-xl p-2 text-slate-500 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-white/10"
                >
                  {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <Globe className="h-4 w-4 text-sky-500" /> {t("pub.websites")}
            </h2>
            <span className="text-xs text-slate-500">{t("pub.availability30d")}</span>
          </div>
          {!data.monitors.length ? (
            <div className="py-6 text-center text-xs text-slate-400">{t("pub.noMonitors")}</div>
          ) : (
            <div className="space-y-3">
              {data.monitors.map((m) => {
                const days = m.daily.length
                  ? m.daily
                  : [{ date: t("pub.today"), availability: m.status === "up" ? 100 : 0, avg_ms: m.response_ms }];
                const avgUptime = days.reduce((s, d) => s + d.availability, 0) / days.length;
                return (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-slate-950/60"
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${m.status === "up" ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-500"}`} />
                        <span className="font-semibold">{m.name}</span>
                      </div>
                      <div className="tabular-nums flex items-center gap-2.5">
                        <span className="font-mono text-xs text-slate-500">{formatMs(m.response_ms)}</span>
                        <span className="font-mono text-xs font-semibold text-emerald-500">{avgUptime.toFixed(2)}%</span>
                        <Badge tone={m.status === "up" ? "emerald" : "rose"}>
                          {m.status === "up" ? t("status.up") : m.status === "down" ? t("status.down") : t("status.pending")}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {days.map((d) => (
                        <div
                          key={d.date}
                          title={`${d.date}: ${d.availability.toFixed(2)}% (${formatMs(d.avg_ms)})`}
                          className={`h-5 flex-1 rounded-sm transition hover:opacity-80 ${
                            d.availability >= 99 ? "bg-emerald-500" : d.availability >= 90 ? "bg-amber-500" : "bg-rose-500"
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <Server className="h-4 w-4 text-indigo-500" /> {t("pub.nodes")}
            </h2>
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> {t("pub.privacyTag")}
            </span>
          </div>
          {!data.agents.length ? (
            <div className="py-6 text-center text-xs text-slate-400">{t("pub.noNodes")}</div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {data.agents.map((a) => {
                const online = a.status === "active";
                const countryCode = resolveHostCountryCode(a.geo, a.name);
                const countryName = getCountryDisplayName(countryCode, lang);
                const osLabel = formatOsLabel(a.os);
                const specText = a.latest
                  ? `${a.latest.cpuCores}C / ${formatBytes(a.latest.memTotal)}`
                  : "-";
                const specFullTitle = a.latest
                  ? `${a.latest.cpuCores} ${t("agent.cores")} / ${formatBytes(a.latest.memTotal)}${a.latest.diskTotal > 0 ? ` / ${formatBytes(a.latest.diskTotal)}` : ""}`
                  : "-";
                const traffic = computeTrafficHealth({
                  upload: a.latest?.netTotalTx ?? 0,
                  download: a.latest?.netTotalRx ?? 0,
                  rxRate: a.latest?.rxRate ?? 0,
                  txRate: a.latest?.txRate ?? 0,
                  plan: a.trafficPlan,
                });
                const healthTone =
                  traffic.level === "critical" ? "rose" : traffic.level === "warning" ? "amber" : "emerald";
                const healthBarClass =
                  traffic.level === "critical"
                    ? "from-rose-500 to-pink-500"
                    : traffic.level === "warning"
                      ? "from-amber-400 to-orange-500"
                      : "from-emerald-400 to-sky-500";

                return (
                  <div
                    key={a.id}
                    data-testid={`public-node-card-${a.id}`}
                    className="space-y-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 dark:border-white/[0.08] dark:bg-slate-950/60"
                  >
                    {/* Header: Identity & Geo Flag */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-semibold">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-500"}`} />
                          <span className="truncate">{a.name}</span>
                        </div>
                        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200/75 bg-white/80 px-2 py-0.5 text-[11px] text-slate-600 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-300">
                          <CountryFlag code={countryCode} lang={lang} className="h-3 w-[18px]" />
                          <span>{countryName}{a.geo?.city ? ` · ${a.geo.city}` : ""}</span>
                        </div>
                      </div>
                      <Badge tone={online ? "emerald" : "rose"}>{online ? t("status.active") : t("status.inactive")}</Badge>
                    </div>

                    {/* Structured 3-Tile Hardware & Runtime Spec Grid */}
                    <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)_minmax(0,0.85fr)] gap-1.5 sm:gap-2">
                      <div className="min-w-0 rounded-xl border border-slate-200/75 bg-white/80 px-2 py-1.5 sm:px-2.5 sm:py-2 dark:border-white/[0.06] dark:bg-slate-900/65">
                        <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400">
                          <Monitor className="h-3 w-3 shrink-0 text-sky-500/80" />
                          <span className="truncate">{t("agent.specEnv")}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-700 sm:text-xs dark:text-slate-200">
                          {osLabel}
                        </div>
                      </div>
                      <div
                        className="min-w-0 rounded-xl border border-slate-200/75 bg-white/80 px-2 py-1.5 sm:px-2.5 sm:py-2 dark:border-white/[0.06] dark:bg-slate-900/65"
                        title={specFullTitle}
                      >
                        <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400">
                          <Cpu className="h-3 w-3 shrink-0 text-violet-500/80" />
                          <span className="truncate">{t("agent.specConfig")}</span>
                        </div>
                        <div className="tabular-nums mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-700 sm:text-xs dark:text-slate-200">
                          {specText}
                        </div>
                      </div>
                      <div className="min-w-0 rounded-xl border border-slate-200/75 bg-white/80 px-2 py-1.5 sm:px-2.5 sm:py-2 dark:border-white/[0.06] dark:bg-slate-900/65">
                        <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400">
                          <Clock className="h-3 w-3 shrink-0 text-emerald-500/80" />
                          <span className="truncate">{t("agent.specUptime")}</span>
                        </div>
                        <div className="tabular-nums mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-700 sm:text-xs dark:text-slate-200">
                          {formatUptime(a.latest?.uptime ?? a.uptime)}
                        </div>
                      </div>
                    </div>

                    {/* Resource Gauges: CPU + Memory + Disk (clean stacked rhythm across all viewports) */}
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 justify-items-center gap-2 rounded-xl border border-slate-200/65 bg-white/60 py-2.5 dark:border-white/[0.05] dark:bg-slate-900/45">
                        <RingGauge value={a.latest ? a.latest.cpuUsage : null} label="CPU" size={52} />
                        <RingGauge value={a.latest ? a.latest.memUsageRate : null} label={t("agent.mem")} size={52} />
                        <RingGauge
                          value={a.latest && a.latest.diskTotal > 0 ? a.latest.diskUsageRate : null}
                          label={t("agent.disk")}
                          size={52}
                        />
                      </div>
                      <div className="min-w-0 space-y-2">
                        <MetricBar
                          label={t("pub.cpuLoad")}
                          percent={a.latest ? a.latest.cpuUsage : null}
                          detail={a.latest ? `${t("agent.load")} ${a.latest.load1.toFixed(2)}` : undefined}
                        />
                        <MetricBar
                          label={t("pub.memory")}
                          percent={a.latest ? a.latest.memUsageRate : null}
                          detail={a.latest ? `${formatBytes(a.latest.memUsed)} / ${formatBytes(a.latest.memTotal)}` : undefined}
                        />
                        <MetricBar
                          label={t("pub.disk")}
                          percent={a.latest && a.latest.diskTotal > 0 ? a.latest.diskUsageRate : null}
                          detail={a.latest && a.latest.diskTotal > 0 ? `${formatBytes(a.latest.diskUsed)} / ${formatBytes(a.latest.diskTotal)}` : undefined}
                        />
                      </div>
                    </div>

                    {/* Traffic Health & Cumulative Consumption */}
                    <div className="space-y-2 rounded-xl border border-slate-200/75 bg-white/80 p-3 dark:border-white/[0.06] dark:bg-slate-900/65">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <Gauge className="h-3.5 w-3.5 text-sky-500" />
                          <span className="font-medium text-slate-600 dark:text-slate-300">{t("agent.trafficHealth")}</span>
                          <Badge tone={healthTone}>{t(`agent.health.${traffic.level}` as I18nKey)}</Badge>
                        </div>
                        <span className="tabular-nums font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {traffic.hasQuota && traffic.quotaBytes
                            ? `${formatBytes(traffic.billedBytes)} / ${formatBytes(traffic.quotaBytes)} (${traffic.percent?.toFixed(1)}%)`
                            : `${t("agent.trafficUsed")} ${formatBytes(traffic.billedBytes)}`}
                        </span>
                      </div>

                      {traffic.hasQuota && traffic.percent !== null && (
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${healthBarClass}`}
                            style={{ width: `${Math.max(3, Math.min(100, traffic.percent))}%` }}
                          />
                        </div>
                      )}

                      <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-emerald-600 dark:text-emerald-400">
                            <ArrowDown className="h-3 w-3" /> {a.latest ? formatRate(a.latest.rxRate) : "-"}
                          </span>
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/10 px-1.5 py-0.5 text-sky-600 dark:text-sky-400">
                            <ArrowUp className="h-3 w-3" /> {a.latest ? formatRate(a.latest.txRate) : "-"}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          {t("agent.trafficTotalRx")} {formatBytes(traffic.download)} / {t("agent.trafficTotalTx")} {formatBytes(traffic.upload)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
