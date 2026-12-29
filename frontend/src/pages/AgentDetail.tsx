import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Radar, RefreshCw } from "lucide-react";
import type { PortExposure, TelemetryFrame } from "@shared/contracts";
import { formatBytes, formatMs, formatRate, formatUptime } from "@shared/format";
import { resolveHostCountryCode } from "@shared/geo";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, Input } from "@/components/ui";
import { SparklineChart } from "@/components/Charts";
import { CountryFlag } from "@/components/CountryFlag";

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
    ipAddresses: string[];
    geo?: { country?: string; region?: string; city?: string } | null;
  };
  live: TelemetryFrame[];
  ports: AgentPortRow[];
}

export default function AgentDetail() {
  const { id } = useParams();
  const agentId = Number(id);
  const { t, lang, toast, liveFrames, liveRevision } = useApp();
  const [detail, setDetail] = useState<AgentDetailResponse | null>(null);
  const [probing, setProbing] = useState(false);
  const [extraPortsText, setExtraPortsText] = useState("");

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/agents" className="rounded-xl border border-slate-200 p-2 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-900">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">{detail.agent.name}</h1>
              <Badge tone={detail.agent.status === "active" ? "emerald" : "rose"}>
                {detail.agent.status === "active" ? t("status.active") : t("status.inactive")}
              </Badge>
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
        <Button variant="secondary" size="sm" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" /> {t("common.refresh")}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">{t("agent.cpuLive")} · {latest?.cpuCores ?? "-"} {t("agent.cores")}</span>
            <span className="tabular-nums font-mono font-semibold text-sky-500">{latest ? `${latest.cpuUsage.toFixed(1)}%` : "-"}</span>
          </div>
          <div className="h-24">
            <SparklineChart values={frames.slice(-90).map((f) => f.cpuUsage)} color="#38bdf8" height={90} />
          </div>
          <div className="tabular-nums mt-2 text-xs text-slate-500">
            {t("agent.load")}：{latest ? `${latest.load1.toFixed(2)} / ${latest.load5.toFixed(2)} / ${latest.load15.toFixed(2)}` : "-"}
          </div>
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">{t("agent.memLive")}</span>
            <span className="tabular-nums font-mono font-semibold text-violet-500">{latest ? `${latest.memUsageRate.toFixed(1)}%` : "-"}</span>
          </div>
          <div className="h-24">
            <SparklineChart values={frames.slice(-90).map((f) => f.memUsageRate)} color="#8b5cf6" height={90} />
          </div>
          <div className="tabular-nums mt-2 text-xs text-slate-500">
            {latest ? `${formatBytes(latest.memUsed)} / ${formatBytes(latest.memTotal)}` : "-"}
          </div>
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">{t("agent.netLive")}</span>
            <span className="tabular-nums font-mono font-semibold text-emerald-500">
              {latest ? formatRate(latest.rxRate + latest.txRate) : "-"}
            </span>
          </div>
          <div className="h-24">
            <SparklineChart
              values={frames.slice(-90).map((f) => (f.rxRate + f.txRate) / 1024)}
              max={100}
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

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              <Radar className="h-4 w-4 text-amber-500" /> {t("agent.ports")}
            </h2>
            <p className="text-xs text-slate-500">{t("agent.portsSub")}</p>
          </div>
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
    </div>
  );
}
