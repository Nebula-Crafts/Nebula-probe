import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Bell, Cpu, HardDrive, Network, Pencil, Radar, RefreshCw } from "lucide-react";
import type { AgentGeo, PortExposure, Renewal, TelemetryFrame, TrafficPlan } from "@shared/contracts";
import { formatBytes, formatMs, formatRate, formatUptime } from "@shared/format";
import { resolveHostCountryCode } from "@shared/geo";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, Input, MetricBar } from "@/components/ui";
import { SparklineChart } from "@/components/Charts";
import { CountryFlag } from "@/components/CountryFlag";
import { AgentEditModal } from "@/components/AgentEditModal";
import { AlertOverrideModal } from "@/components/AlertOverrideModal";

interface AgentPortRow {
  port: number;
  protocol: string;
  bindAddress: string;
  processName: string;
  pid: number;
  exposure: PortExposure;
  serviceName: string;
  risk: "low" | "medium" | "high" | "critical";
  externalLatencyMs: number | null;
  externalCheckedAt: string | null;
}

interface HistoryPoint {
  recordedAt: string;
  cpuUsage: number;
  memUsageRate: number;
  load1: number;
  rxRate: number;
  txRate: number;
}

interface AgentDetailResponse {
  agent: {
    id: number;
    name: string;
    status: string;
    hostname: string;
    publicIp: string;
    os: string;
    version: string;
    uptime: number;
    groupName: string | null;
    remark: string;
    ipAddresses: string[];
    geo: AgentGeo | null;
    renewal: Renewal | null;
    trafficPlan: TrafficPlan | null;
  };
  live: TelemetryFrame[];
  history: HistoryPoint[];
  ports: AgentPortRow[];
}

export default function AgentDetail() {
  const { id } = useParams();
  const agentId = Number(id);
  const { user, t, lang, toast, liveFrames, liveRevision } = useApp();
  const [detail, setDetail] = useState<AgentDetailResponse | null>(null);
  const [probing, setProbing] = useState(false);
  const [extraPortsText, setExtraPortsText] = useState("");
  const [chartRange, setChartRange] = useState<"live" | "24h">("live");
  const [editOpen, setEditOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);

  const load = useCallback(() => {
    if (!agentId) return;
    apiFetch<AgentDetailResponse>(`/api/agents/${agentId}`)
      .then(setDetail)
      .catch(() => {});
  }, [agentId]);

  useEffect(() => {
    load();
  }, [load, liveRevision]);

  async function runPortAudit() {
    setProbing(true);
    try {
      const extraPorts = extraPortsText
        .split(/[,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535);
      const res = await apiFetch<{ checked: number; publicOpen: number; target: string }>(`/api/agents/${agentId}/ports/probe`, {
        method: "POST",
        body: JSON.stringify({ extraPorts }),
      });
      toast(`External probe on ${res.target}: ${res.publicOpen} / ${res.checked} ports open`);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Port probe failed", "error");
    } finally {
      setProbing(false);
    }
  }

  const frames = liveFrames[agentId]?.length ? liveFrames[agentId] : detail?.live ?? [];
  const latest = frames[frames.length - 1];
  const history = detail?.history ?? [];

  const cpuSeries = chartRange === "live" ? frames.slice(-90).map((f) => f.cpuUsage) : history.map((h) => h.cpuUsage);
  const memSeries = chartRange === "live" ? frames.slice(-90).map((f) => f.memUsageRate) : history.map((h) => h.memUsageRate);
  const netSeries =
    chartRange === "live"
      ? frames.slice(-90).map((f) => (f.rxRate + f.txRate) / 1024)
      : history.map((h) => (h.rxRate + h.txRate) / 1024);

  const exposureBadge = (exp: PortExposure) => {
    const map: Record<PortExposure, { tone: "rose" | "emerald" | "slate" | "amber"; label: string }> = {
      public_open: { tone: "rose", label: t("port.public_open") },
      public_filtered: { tone: "emerald", label: t("port.public_filtered") },
      local_only: { tone: "slate", label: t("port.local_only") },
      unknown: { tone: "amber", label: t("port.unknown") },
    };
    return <Badge tone={map[exp].tone}>{map[exp].label}</Badge>;
  };

  if (!detail) return <div className="py-12 text-center text-sm text-slate-400">{t("common.loading")}</div>;

  const isAdmin = user?.role === "admin";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/agents" className="rounded-xl border border-slate-200 p-2 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-900">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{detail.agent.name}</h1>
              <Badge tone={detail.agent.status === "active" ? "emerald" : "rose"}>
                {detail.agent.status === "active" ? t("status.active") : t("status.inactive")}
              </Badge>
              {detail.agent.groupName && <Badge tone="slate">{detail.agent.groupName}</Badge>}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
              <span>{detail.agent.hostname}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300">
                <CountryFlag code={resolveHostCountryCode(detail.agent.geo, detail.agent.name)} lang={lang} />
                <span>{detail.agent.publicIp || detail.agent.ipAddresses[0] || "-"}</span>
              </span>
              <span>·</span>
              <span>{detail.agent.version || detail.agent.os}</span>
              <span>·</span>
              <span>{t("agent.uptime")} {formatUptime(latest?.uptime ?? detail.agent.uptime)}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200/80 bg-white/80 p-0.5 text-xs dark:border-white/[0.08] dark:bg-slate-900/80">
            <button
              type="button"
              onClick={() => setChartRange("live")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${chartRange === "live" ? "bg-sky-500 text-white" : "text-slate-500"}`}
            >
              {t("agent.liveMode")}
            </button>
            <button
              type="button"
              onClick={() => setChartRange("24h")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${chartRange === "24h" ? "bg-sky-500 text-white" : "text-slate-500"}`}
            >
              {t("agent.history24h")} ({history.length})
            </button>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setAlertOpen(true)}>
            <Bell className="h-3.5 w-3.5" /> {t("mon.alertRule")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="h-3.5 w-3.5" /> {t("common.edit")}
          </Button>
          <Button variant="secondary" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> {t("common.refresh")}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">
              {chartRange === "live" ? t("agent.cpuLive") : `CPU (${t("agent.history24h")})`} · {latest?.cpuCores ?? "-"} {t("agent.cores")}
            </span>
            <span className="tabular-nums font-mono font-semibold text-sky-500">{latest ? `${latest.cpuUsage.toFixed(1)}%` : "-"}</span>
          </div>
          <div className="h-24 overflow-hidden">
            <SparklineChart values={cpuSeries} color="#38bdf8" height={90} />
          </div>
          <div className="tabular-nums mt-2 text-xs text-slate-500">
            {t("agent.load")}：{latest ? `${latest.load1.toFixed(2)} / ${latest.load5.toFixed(2)} / ${latest.load15.toFixed(2)}` : "-"}
          </div>
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">
              {chartRange === "live" ? t("agent.memLive") : `${t("agent.mem")} (${t("agent.history24h")})`}
            </span>
            <span className="tabular-nums font-mono font-semibold text-violet-500">{latest ? `${latest.memUsageRate.toFixed(1)}%` : "-"}</span>
          </div>
          <div className="h-24 overflow-hidden">
            <SparklineChart values={memSeries} color="#8b5cf6" height={90} />
          </div>
          <div className="tabular-nums mt-2 text-xs text-slate-500">
            {latest ? `${formatBytes(latest.memUsed)} / ${formatBytes(latest.memTotal)}` : "-"}
          </div>
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">
              {chartRange === "live" ? t("agent.netLive") : `${t("agent.networksDetail")} (${t("agent.history24h")})`}
            </span>
            <span className="tabular-nums font-mono font-semibold text-emerald-500">
              {latest ? formatRate(latest.rxRate + latest.txRate) : "-"}
            </span>
          </div>
          <div className="h-24 overflow-hidden">
            <SparklineChart
              values={netSeries}
              max={Math.max(100, ...netSeries)}
              color="#10b981"
              height={90}
              unit=" KB/s"
            />
          </div>
          <div className="tabular-nums mt-2 text-xs text-slate-500">
            {t("agent.rx")} {latest ? formatRate(latest.rxRate) : "-"} · {t("agent.tx")} {latest ? formatRate(latest.txRate) : "-"}
          </div>
        </Card>
      </div>

      {/* Hardware, Multi-Disk & Multi-NIC Breakdown */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <HardDrive className="h-4 w-4 text-sky-500" /> {t("agent.disksDetail")}
            </h2>
            {latest?.cpuModel && (
              <span className="inline-flex max-w-[60%] items-center gap-1 truncate text-[11px] text-slate-400" title={latest.cpuModel}>
                <Cpu className="h-3 w-3 shrink-0" /> {latest.cpuModel}
              </span>
            )}
          </div>
          {!latest?.disks.length ? (
            <div className="py-6 text-center text-xs text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="space-y-3">
              {latest.disks.map((d) => (
                <div key={`${d.device}-${d.mount}`} className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-white/[0.06] dark:bg-slate-950/50">
                  <MetricBar
                    label={`${d.mount} (${d.fsType || d.device})`}
                    percent={d.usageRate}
                    detail={`${formatBytes(d.used)} / ${formatBytes(d.total)}`}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Network className="h-4 w-4 text-emerald-500" /> {t("agent.networksDetail")}
            </h2>
            <span className="font-mono text-[11px] text-slate-400">
              {detail.agent.ipAddresses.slice(0, 3).join(", ") || "-"}
            </span>
          </div>
          {!latest?.networks.length ? (
            <div className="py-6 text-center text-xs text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-white/[0.08]">
                  <tr>
                    <th className="py-1.5 pr-3">网卡</th>
                    <th className="py-1.5 pr-3">{t("agent.rx")} / {t("agent.tx")}</th>
                    <th className="py-1.5">累计收发</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 font-mono dark:divide-white/[0.06]">
                  {latest.networks.map((n) => (
                    <tr key={n.iface}>
                      <td className="py-2 pr-3 font-semibold">{n.iface}</td>
                      <td className="tabular-nums py-2 pr-3 text-slate-600 dark:text-slate-300">
                        ↓ {formatRate(n.rxRate)} / ↑ {formatRate(n.txRate)}
                      </td>
                      <td className="tabular-nums py-2 text-slate-500">
                        {formatBytes(n.bytesRecv)} / {formatBytes(n.bytesSent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              <Radar className="h-4 w-4 text-amber-500" /> {t("agent.ports")}
            </h2>
            <p className="text-xs text-slate-500">{t("agent.portsSub")}</p>
          </div>
          {isAdmin ? (
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <Input
                value={extraPortsText}
                onChange={(e) => setExtraPortsText(e.target.value)}
                placeholder={t("agent.extraPortsPlaceholder")}
                className="min-w-0 flex-1 text-xs sm:w-48 sm:flex-none"
              />
              <Button size="sm" disabled={probing} onClick={runPortAudit}>
                <Radar className="h-3.5 w-3.5" /> {probing ? t("common.loading") : t("agent.probeExternal")}
              </Button>
            </div>
          ) : (
            <Badge tone="slate">{t("agent.adminOnlyProbe")}</Badge>
          )}
        </div>

        {!detail.ports.length ? (
          <div className="py-8 text-center text-sm text-slate-400">{t("common.empty")}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-4">{t("agent.colPort")}</th>
                  <th className="py-2 pr-4">{t("agent.colBind")}</th>
                  <th className="py-2 pr-4">{t("agent.colProcess")}</th>
                  <th className="py-2 pr-4">{t("agent.colExposure")}</th>
                  <th className="py-2 pr-4">{t("agent.colRisk")}</th>
                  <th className="py-2">{t("agent.colRtt")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                {detail.ports.map((p) => (
                  <tr key={`${p.port}/${p.protocol}`}>
                    <td className="tabular-nums py-2.5 pr-4 font-mono font-semibold">{p.port}/{p.protocol}</td>
                    <td className="tabular-nums py-2.5 pr-4 font-mono text-slate-500">{p.bindAddress}</td>
                    <td className="py-2.5 pr-4">
                      {p.processName || "-"} {p.serviceName ? <Badge tone="sky">{p.serviceName}</Badge> : null}
                    </td>
                    <td className="py-2.5 pr-4">{exposureBadge(p.exposure)}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={p.risk === "critical" || p.risk === "high" ? "rose" : p.risk === "medium" ? "amber" : "slate"}>
                        {t(`sev.${p.risk}`)}
                      </Badge>
                    </td>
                    <td className="tabular-nums py-2.5 font-mono text-slate-500">{formatMs(p.externalLatencyMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AgentEditModal agent={editOpen ? detail.agent : null} onClose={() => setEditOpen(false)} onSaved={load} />
      <AlertOverrideModal
        open={alertOpen}
        scope="agent"
        targetId={detail.agent.id}
        targetName={detail.agent.name}
        onClose={() => setAlertOpen(false)}
      />
    </div>
  );
}
