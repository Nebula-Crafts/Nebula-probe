import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Gauge,
  Monitor,
  Pencil,
  Radar,
  Server,
  Trash2,
} from "lucide-react";
import type { AgentGeo, Renewal, TelemetryFrame, TrafficPlan } from "@shared/contracts";
import {
  computeDiskSummary,
  computeNetworkTotals,
  computeTrafficHealth,
  daysUntil,
  formatBytes,
  formatOsLabel,
  formatRate,
  formatUptime,
} from "@shared/format";
import { getCountryDisplayName, resolveHostCountryCode } from "@shared/geo";
import { useApp } from "@/providers/appContext";
import { Badge, Card, MetricBar } from "@/components/ui";
import { SparklineChart } from "@/components/Charts";
import { CountryFlag } from "@/components/CountryFlag";
import type { I18nKey } from "@/lib/i18n";

export interface HostProbeCardData {
  id: number;
  name: string;
  status: string;
  hostname: string;
  publicIp: string;
  os: string;
  uptime: number;
  groupName?: string | null;
  sortOrder?: number;
  remark?: string;
  geo?: Partial<AgentGeo> | null;
  renewal?: Renewal | null;
  trafficPlan?: TrafficPlan | null;
  latest: TelemetryFrame | null;
  portSummary?: { total: number; publicOpen: number; highRisk: number };
}

export function HostProbeCard({
  host,
  frames,
  onEdit,
  onAlertRule,
  onMoveUp,
  onMoveDown,
  onDelete,
  compact = false,
}: {
  host: HostProbeCardData;
  frames: TelemetryFrame[];
  onEdit?: (host: HostProbeCardData) => void;
  onAlertRule?: (host: HostProbeCardData) => void;
  onMoveUp?: (id: number) => void;
  onMoveDown?: (id: number) => void;
  onDelete?: (host: HostProbeCardData) => void;
  compact?: boolean;
}) {
  const { t, lang } = useApp();
  const latest = frames[frames.length - 1] ?? host.latest;
  const disk = computeDiskSummary(latest?.disks ?? []);
  const net = computeNetworkTotals(latest?.networks ?? [], host.trafficPlan?.interfaces ?? []);
  const traffic = computeTrafficHealth({
    upload: net.upload,
    download: net.download,
    rxRate: latest?.rxRate ?? net.rxRate,
    txRate: latest?.txRate ?? net.txRate,
    plan: host.trafficPlan,
  });

  const online = host.status === "active";
  const countryCode = resolveHostCountryCode(host.geo, host.name);
  const countryName = getCountryDisplayName(countryCode, lang);
  const displayIp = host.publicIp || host.hostname;
  const renewDays = host.renewal?.due ? daysUntil(host.renewal.due) : null;
  const osLabel = formatOsLabel(host.os);
  const specSummary = latest
    ? `${latest.cpuCores}C / ${formatBytes(latest.memTotal)}`
    : "-";
  const specFullTitle = latest
    ? `${latest.cpuCores} ${t("agent.cores")} / ${formatBytes(latest.memTotal)} ${t("agent.mem")}${disk.total > 0 ? ` / ${formatBytes(disk.total)} ${t("agent.disk")}` : ""}`
    : "-";

  const healthTone =
    traffic.level === "critical" ? "rose" : traffic.level === "warning" ? "amber" : "emerald";
  const healthBarClass =
    traffic.level === "critical"
      ? "from-rose-500 to-pink-500"
      : traffic.level === "warning"
        ? "from-amber-400 to-orange-500"
        : "from-emerald-400 to-sky-500";

  return (
    <Card className="flex min-w-0 flex-col justify-between gap-3.5 overflow-hidden p-3.5 transition hover:border-sky-500/45 sm:p-4 dark:hover:border-sky-400/35">
      {/* Zone 1: Identity Header & Location/Action Row (responsive wrap, zero overflow) */}
      <div className="min-w-0 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <Link to={`/agents/${host.id}`} className="group flex min-w-0 flex-1 items-center gap-2 font-semibold group-hover:text-sky-500">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                online ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-rose-500"
              }`}
            />
            <Server className="h-4 w-4 shrink-0 text-sky-500" />
            <span className="truncate">{host.name}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            {host.groupName && !compact && <Badge tone="slate">{host.groupName}</Badge>}
            <Badge tone={online ? "emerald" : "rose"}>{online ? t("status.active") : t("status.inactive")}</Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/agents/${host.id}`} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className="tabular-nums inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-100/80 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-200"
              title={countryCode ? `${countryName} (${countryCode})` : countryName}
            >
              <CountryFlag code={countryCode} lang={lang} />
              <span className="truncate">{displayIp}</span>
            </span>
            {host.geo?.city && (
              <span className="truncate text-[11px] text-slate-400 dark:text-slate-500">
                {countryName} · {host.geo.city}
              </span>
            )}
          </Link>

          {(onMoveUp || onMoveDown || onAlertRule || onEdit || onDelete) && (
            <div className="flex shrink-0 items-center gap-0.5">
              {onMoveUp && (
                <button
                  type="button"
                  onClick={() => onMoveUp(host.id)}
                  title="上移"
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-white/[0.08] dark:hover:text-slate-200"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              )}
              {onMoveDown && (
                <button
                  type="button"
                  onClick={() => onMoveDown(host.id)}
                  title="下移"
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-white/[0.08] dark:hover:text-slate-200"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              )}
              {onAlertRule && (
                <button
                  type="button"
                  onClick={() => onAlertRule(host)}
                  title={t("mon.alertRule")}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-amber-500/10 hover:text-amber-500"
                >
                  <Bell className="h-3.5 w-3.5" />
                </button>
              )}
              {onEdit && (
                <button
                  type="button"
                  onClick={() => onEdit(host)}
                  title={t("common.edit")}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-sky-500/10 hover:text-sky-500"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(host)}
                  title={t("common.delete")}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Zone 2: Structured 3-Tile Hardware & Runtime Spec Grid (zero dot-concatenation) */}
        <div
          data-testid={`host-spec-grid-${host.id}`}
          className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)_minmax(0,0.85fr)] gap-1.5 sm:gap-2"
        >
          <div className="min-w-0 rounded-xl border border-slate-200/75 bg-slate-50/85 px-2 py-1.5 sm:px-2.5 sm:py-2 dark:border-white/[0.06] dark:bg-slate-950/55">
            <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400 dark:text-slate-500">
              <Monitor className="h-3 w-3 shrink-0 text-sky-500/80" />
              <span className="truncate">{t("agent.specEnv")}</span>
            </div>
            <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-700 sm:text-xs dark:text-slate-200" title={host.os || osLabel}>
              {osLabel}
            </div>
          </div>

          <div
            className="min-w-0 rounded-xl border border-slate-200/75 bg-slate-50/85 px-2 py-1.5 sm:px-2.5 sm:py-2 dark:border-white/[0.06] dark:bg-slate-950/55"
            title={specFullTitle}
          >
            <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400 dark:text-slate-500">
              <Cpu className="h-3 w-3 shrink-0 text-violet-500/80" />
              <span className="truncate">{t("agent.specConfig")}</span>
            </div>
            <div className="tabular-nums mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-700 sm:text-xs dark:text-slate-200">
              {specSummary}
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-slate-200/75 bg-slate-50/85 px-2 py-1.5 sm:px-2.5 sm:py-2 dark:border-white/[0.06] dark:bg-slate-950/55">
            <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400 dark:text-slate-500">
              <Clock className="h-3 w-3 shrink-0 text-emerald-500/80" />
              <span className="truncate">{t("agent.specUptime")}</span>
            </div>
            <div className="tabular-nums mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-700 sm:text-xs dark:text-slate-200">
              {formatUptime(latest?.uptime ?? host.uptime)}
            </div>
          </div>
        </div>
      </div>

      {/* Zone 3: Isolated 1s Live Waveform Well (strictly bounded, zero overlap) */}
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

      {/* Zone 4: Resource Gauges (Cleanly separated below waveform well) */}
      <div data-testid={`host-metrics-box-${host.id}`} className="space-y-2.5">
        <MetricBar
          label="CPU"
          percent={latest ? latest.cpuUsage : null}
          detail={latest ? `${t("agent.load")} ${latest.load1.toFixed(2)}` : undefined}
        />
        <MetricBar
          label={t("agent.mem")}
          percent={latest ? latest.memUsageRate : null}
          detail={latest ? `${formatBytes(latest.memUsed)} / ${formatBytes(latest.memTotal)}` : undefined}
        />
        <MetricBar
          label={t("agent.disk")}
          percent={disk.total > 0 ? disk.percent : null}
          detail={disk.total > 0 ? `${formatBytes(disk.used)} / ${formatBytes(disk.total)}` : undefined}
        />
      </div>

      {/* Zone 5: Dedicated Traffic Health & Cumulative Consumption Module */}
      <div
        data-testid={`host-traffic-health-${host.id}`}
        className="space-y-2.5 rounded-xl border border-slate-200/75 bg-slate-50/80 p-3 dark:border-white/[0.06] dark:bg-slate-950/55"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <Gauge className="h-3.5 w-3.5 text-sky-500" />
            <span className="font-medium text-slate-600 dark:text-slate-300">{t("agent.trafficHealth")}</span>
            <Badge tone={healthTone}>{t(`agent.health.${traffic.level}` as I18nKey)}</Badge>
          </div>
          <span className="tabular-nums font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
            {traffic.hasQuota && traffic.quotaBytes
              ? `${formatBytes(traffic.billedBytes)} / ${formatBytes(traffic.quotaBytes)} (${traffic.percent?.toFixed(1)}%)`
              : `${t("agent.trafficUnlimited")} · ${formatBytes(traffic.billedBytes)}`}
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
              <ArrowDown className="h-3 w-3" /> {latest ? formatRate(latest.rxRate) : "-"}
            </span>
            <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/10 px-1.5 py-0.5 text-sky-600 dark:text-sky-400">
              <ArrowUp className="h-3 w-3" /> {latest ? formatRate(latest.txRate) : "-"}
            </span>
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">
            {t("agent.trafficTotalRx")} {formatBytes(traffic.download)} / {t("agent.trafficTotalTx")} {formatBytes(traffic.upload)}
          </span>
        </div>
      </div>

      {/* Zone 6: Renewal & Open Ports Footer */}
      {(host.portSummary || (renewDays !== null && !compact)) && (
        <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 text-xs dark:border-white/[0.06]">
          <div className="flex items-center gap-1.5">
            {renewDays !== null && !compact && (
              <Badge tone={renewDays <= 0 ? "rose" : renewDays <= 7 ? "amber" : "slate"}>
                <CalendarClock className="h-3 w-3" />
                {renewDays}d
              </Badge>
            )}
            {traffic.resetDay && (
              <span className="text-[11px] text-slate-400">
                {t("agent.trafficResetHint")}: {traffic.resetDay}
              </span>
            )}
          </div>
          {host.portSummary && (
            <Link
              to={`/agents/${host.id}`}
              className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-medium text-sky-600 transition hover:bg-sky-500/10 dark:text-sky-400"
            >
              <Radar className="h-3.5 w-3.5" />
              {host.portSummary.publicOpen} {t("agent.openPortsCount")}
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
