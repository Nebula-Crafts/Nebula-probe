import { Link } from "react-router-dom";
import { Activity, ArrowDown, ArrowUp, Radar, Server, Trash2 } from "lucide-react";
import type { TelemetryFrame } from "@shared/contracts";
import { computeDiskSummary, formatBytes, formatRate, formatUptime } from "@shared/format";
import { getCountryDisplayName, resolveHostCountryCode } from "@shared/geo";
import { useApp } from "@/providers/appContext";
import { Badge, Card, MetricBar } from "@/components/ui";
import { SparklineChart } from "@/components/Charts";
import { CountryFlag } from "@/components/CountryFlag";

export interface HostProbeCardData {
  id: number;
  name: string;
  status: string;
  hostname: string;
  publicIp: string;
  os: string;
  uptime: number;
  geo?: { country?: string; region?: string; city?: string; lat?: number; lon?: number } | null;
  latest: TelemetryFrame | null;
  portSummary?: { total: number; publicOpen: number; highRisk: number };
}

export function HostProbeCard({
  host,
  frames,
  onDelete,
  compact = false,
}: {
  host: HostProbeCardData;
  frames: TelemetryFrame[];
  onDelete?: (id: number) => void;
  compact?: boolean;
}) {
  const { t, lang } = useApp();
  const latest = frames[frames.length - 1] ?? host.latest;
  const disk = computeDiskSummary(latest?.disks ?? []);
  const online = host.status === "active";
  const countryCode = resolveHostCountryCode(host.geo, host.name);
  const countryName = getCountryDisplayName(countryCode, lang);
  const displayIp = host.publicIp || host.hostname;

  return (
    <Card className="flex flex-col justify-between gap-4 p-4 transition hover:border-sky-500/45 dark:hover:border-sky-400/35">
      {/* Zone 1: Identity & Hardware Metadata */}
      <div className="flex items-start justify-between gap-2">
        <Link to={`/agents/${host.id}`} className="group min-w-0 flex-1">
          <div className="flex items-center gap-2 font-semibold group-hover:text-sky-500">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                online ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-500"
              }`}
            />
            <Server className="h-4 w-4 shrink-0 text-sky-500" />
            <span className="truncate">{host.name}</span>
          </div>
          <div className="tabular-nums mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span
              className="inline-flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300"
              title={countryCode ? `${countryName} (${countryCode})` : countryName}
            >
              <CountryFlag code={countryCode} lang={lang} />
              <span>{displayIp}</span>
            </span>
            <span>·</span>
            {!compact && (
              <>
                <span>{host.os || "Linux"}</span>
                <span>·</span>
              </>
            )}
            {latest && (
              <>
                <span className="font-mono">
                  {latest.cpuCores}C / {formatBytes(latest.memTotal)}
                </span>
                <span>·</span>
              </>
            )}
            <span>{formatUptime(latest?.uptime ?? host.uptime)}</span>
          </div>
        </Link>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge tone={online ? "emerald" : "rose"}>{online ? t("status.active") : t("status.inactive")}</Badge>
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(host.id)}
              title={t("common.delete")}
              className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Zone 2: Isolated 1s Live Waveform Well (strictly bounded, zero overlap) */}
      <Link
        to={`/agents/${host.id}`}
        data-testid={`host-wave-box-${host.id}`}
        className="block rounded-xl border border-slate-200/80 bg-slate-50/90 p-3 transition hover:border-sky-500/40 dark:border-white/[0.06] dark:bg-slate-950/70"
      >
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
            <Activity className="h-3.5 w-3.5 text-sky-500" />
            {t("agent.cpuLive")}
          </span>
          <span className="tabular-nums font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
            {latest ? `${latest.cpuUsage.toFixed(1)}%` : "-"}
          </span>
        </div>
        <div className="h-12 w-full overflow-hidden">
          <SparklineChart
            values={frames.slice(-45).map((f) => f.cpuUsage)}
            color="#38bdf8"
            height={48}
            showValue={false}
          />
        </div>
      </Link>

      {/* Zone 3: Resource Gauges (Cleanly separated below waveform well) */}
      <div data-testid={`host-metrics-box-${host.id}`} className="space-y-2.5">
        <MetricBar
          label="CPU"
          percent={latest ? latest.cpuUsage : null}
          detail={latest ? `${t("agent.load")} ${latest.load1.toFixed(2)}` : undefined}
        />
        <MetricBar
          label={t("agent.mem")}
          percent={latest ? latest.memUsageRate : null}
          detail={latest ? formatBytes(latest.memUsed) : undefined}
        />
        <MetricBar
          label={t("agent.disk")}
          percent={disk.total > 0 ? disk.percent : null}
          detail={disk.total > 0 ? formatBytes(disk.used) : undefined}
        />
      </div>

      {/* Zone 4: Network Throughput Pills & Open Ports Link */}
      <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-xs dark:border-white/[0.06]">
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-0.5 text-emerald-600 dark:text-emerald-400">
            <ArrowDown className="h-3 w-3" /> {latest ? formatRate(latest.rxRate) : "-"}
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg bg-sky-500/10 px-2 py-0.5 text-sky-600 dark:text-sky-400">
            <ArrowUp className="h-3 w-3" /> {latest ? formatRate(latest.txRate) : "-"}
          </span>
        </div>
        {host.portSummary && (
          <Link
            to={`/agents/${host.id}`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-medium text-sky-600 transition hover:bg-sky-500/10 dark:text-sky-400"
          >
            <Radar className="h-3.5 w-3.5" />
            {host.portSummary.publicOpen} {t("agent.openPortsCount")}
          </Link>
        )}
      </div>
    </Card>
  );
}
