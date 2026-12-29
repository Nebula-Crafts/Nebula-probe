import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Activity, ArrowDown, ArrowUp, CheckCircle2, Clock, Globe, Languages, MapPin, Moon, Server, ShieldCheck, Sun } from "lucide-react";
import { formatMs, formatRate, formatUptime } from "@shared/format";
import { getCountryDisplayName, resolveHostCountryCode } from "@shared/geo";
import { useApp } from "@/providers/appContext";
import { Badge, Card, MetricBar, RingGauge } from "@/components/ui";
import { CountryFlag } from "@/components/CountryFlag";

interface PublicTelemetryPoint {
  ts: number;
  cpuUsage: number;
  memUsageRate: number;
  rxRate: number;
  txRate: number;
  uptime: number;
  load1: number;
}

interface PublicStatusPayload {
  title: string;
  description: string;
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
      <div className="mx-auto max-w-5xl space-y-6">
        <div
          className={`relative overflow-hidden rounded-3xl border p-6 shadow-lg backdrop-blur-md ${
            allUp
              ? "border-emerald-500/30 bg-gradient-to-br from-emerald-500/12 via-white/90 to-sky-500/10 dark:from-emerald-500/15 dark:via-slate-900/85 dark:to-sky-500/10"
              : "border-amber-500/35 bg-gradient-to-br from-amber-500/12 via-white/90 to-rose-500/10 dark:from-amber-500/15 dark:via-slate-900/85 dark:to-rose-500/10"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img src="/logo.svg" alt="Nebula-probe" className="h-12 w-12 rounded-2xl shadow-md shadow-sky-500/20" />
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
            <div className="grid gap-4 md:grid-cols-2">
              {data.agents.map((a) => {
                const online = a.status === "active";
                const countryCode = resolveHostCountryCode(a.geo, a.name);
                const countryName = getCountryDisplayName(countryCode, lang);
                return (
                  <div
                    key={a.id}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 dark:border-white/[0.08] dark:bg-slate-950/60"
                  >
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 font-semibold">
                          <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-500"}`} />
                          {a.name}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <CountryFlag code={countryCode} lang={lang} className="h-3 w-[18px]" />
                            <span>{countryName}{a.geo?.city ? ` · ${a.geo.city}` : ""}</span>
                          </span>
                          <span>·</span>
                          <span>{a.os || "Linux"}</span>
                          {!countryCode && a.geo?.city && (
                            <span className="inline-flex items-center gap-0.5">
                              <MapPin className="h-3 w-3" /> {a.geo.city}
                            </span>
                          )}
                          <span className="tabular-nums inline-flex items-center gap-0.5 font-mono">
                            <Clock className="h-3 w-3" /> {formatUptime(a.latest?.uptime ?? a.uptime)}
                          </span>
                        </div>
                      </div>
                      <Badge tone={online ? "emerald" : "rose"}>{online ? t("status.active") : t("status.inactive")}</Badge>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="flex shrink-0 items-center gap-3">
                        <RingGauge value={a.latest ? a.latest.cpuUsage : null} label="CPU" />
                        <RingGauge value={a.latest ? a.latest.memUsageRate : null} label={t("agent.mem")} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <MetricBar label={t("pub.cpuLoad")} percent={a.latest ? a.latest.cpuUsage : null} detail={a.latest ? `${t("agent.load")} ${a.latest.load1.toFixed(2)}` : undefined} />
                        <MetricBar label={t("pub.memory")} percent={a.latest ? a.latest.memUsageRate : null} />
                        <div className="tabular-nums flex items-center justify-between pt-1 font-mono text-[11px]">
                          <span className="inline-flex items-center gap-1 text-emerald-500">
                            <ArrowDown className="h-3 w-3" /> {a.latest ? formatRate(a.latest.rxRate) : "-"}
                          </span>
                          <span className="inline-flex items-center gap-1 text-sky-500">
                            <ArrowUp className="h-3 w-3" /> {a.latest ? formatRate(a.latest.txRate) : "-"}
                          </span>
                        </div>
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
