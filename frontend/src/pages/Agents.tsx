import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Plus, Radar, Server, Trash2 } from "lucide-react";
import type { TelemetryFrame } from "@shared/contracts";
import { computeDiskSummary, formatBytes, formatRate, formatUptime } from "@shared/format";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, Modal } from "@/components/ui";
import { SparklineChart } from "@/components/Charts";

interface AgentListItem {
  id: number;
  name: string;
  status: string;
  hostname: string;
  publicIp: string;
  os: string;
  version: string;
  uptime: number;
  groupName: string | null;
  latest: TelemetryFrame | null;
  portSummary: { total: number; publicOpen: number; highRisk: number };
}

export default function Agents() {
  const { t, toast, liveFrames, liveRevision } = useApp();
  const [agents, setAgents] = useState<AgentListItem[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [token, setToken] = useState("");

  const load = useCallback(() => {
    apiFetch<{ agents: AgentListItem[] }>("/api/agents")
      .then((res) => setAgents(res.agents))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load, liveRevision]);

  async function openInstall() {
    setAddOpen(true);
    try {
      const res = await apiFetch<{ token: string }>("/api/agents/token", { method: "POST" });
      setToken(res.token);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Token generation failed", "error");
    }
  }

  async function removeAgent(id: number) {
    await apiFetch(`/api/agents/${id}`, { method: "DELETE" });
    toast("Host removed");
    load();
  }

  const installCmd = `curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- --server "${window.location.origin}" --token "${token || "<GENERATING>"}"`;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("agent.title")}</h1>
          <p className="text-xs text-slate-500">1-second real-time WebSocket stream · Open port audit · Web attack telemetry</p>
        </div>
        <Button onClick={openInstall}>
          <Plus className="h-4 w-4" /> {t("agent.add")}
        </Button>
      </div>

      {!agents.length ? (
        <Card className="py-12 text-center text-sm text-slate-400">{t("common.empty")}</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((a) => {
            const frames = liveFrames[a.id] ?? (a.latest ? [a.latest] : []);
            const latest = frames[frames.length - 1];
            const disk = computeDiskSummary(latest?.disks ?? []);
            return (
              <Card key={a.id} className="flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/agents/${a.id}`} className="group">
                      <div className="flex items-center gap-2 font-semibold group-hover:text-sky-500">
                        <Server className="h-4 w-4 text-sky-500" />
                        {a.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {a.publicIp || a.hostname} · {a.os || "Linux"} · {formatUptime(latest?.uptime ?? a.uptime)}
                      </div>
                    </Link>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={a.status === "active" ? "emerald" : "rose"}>{a.status}</Badge>
                      <button onClick={() => removeAgent(a.id)} className="rounded p-1 text-slate-400 hover:text-rose-500">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 h-16">
                    <SparklineChart values={frames.slice(-45).map((f) => f.cpuUsage)} color="#38bdf8" height={64} />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800/70">
                      <div className="text-slate-500">CPU</div>
                      <div className="font-mono font-semibold">{latest ? `${latest.cpuUsage.toFixed(1)}%` : "-"}</div>
                    </div>
                    <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800/70">
                      <div className="text-slate-500">MEM</div>
                      <div className="font-mono font-semibold">{latest ? `${latest.memUsageRate.toFixed(1)}%` : "-"}</div>
                    </div>
                    <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800/70">
                      <div className="text-slate-500">DISK</div>
                      <div className="font-mono font-semibold">{disk.total > 0 ? `${disk.percent}%` : "-"}</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200/70 pt-3 text-xs dark:border-slate-800">
                  <span className="font-mono text-slate-500">
                    ↓ {latest ? formatRate(latest.rxRate) : "-"} · ↑ {latest ? formatRate(latest.txRate) : "-"}
                    {latest ? ` · ${formatBytes(latest.memTotal)}` : ""}
                  </span>
                  <Link to={`/agents/${a.id}`} className="inline-flex items-center gap-1 font-medium text-sky-500 hover:underline">
                    <Radar className="h-3.5 w-3.5" />
                    {a.portSummary.publicOpen} open
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={addOpen} title={t("agent.add")} onClose={() => setAddOpen(false)}>
        <div className="space-y-4 text-sm">
          <p className="text-slate-500">{t("agent.installHint")}</p>
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-sky-300">{installCmd}</pre>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                navigator.clipboard.writeText(installCmd);
                toast(t("common.copied"));
              }}
            >
              <Copy className="h-4 w-4" /> {t("common.copy")}
            </Button>
            <Button onClick={() => setAddOpen(false)}>{t("common.cancel")}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
