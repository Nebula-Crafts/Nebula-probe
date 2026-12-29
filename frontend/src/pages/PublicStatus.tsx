import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Globe, Server } from "lucide-react";
import { formatMs, formatRate, formatUptime } from "@shared/format";
import type { TelemetryFrame } from "@shared/contracts";
import { Badge, Card } from "@/components/ui";

interface PublicStatusPayload {
  title: string;
  description: string;
  monitors: Array<{
    id: number;
    name: string;
    url: string;
    status: string;
    response_ms: number;
    daily: Array<{ date: string; availability: number }>;
  }>;
  agents: Array<{
    id: number;
    name: string;
    status: string;
    os: string;
    uptime: number;
    latest: TelemetryFrame | null;
  }>;
}

export default function PublicStatus() {
  const { userId } = useParams();
  const [data, setData] = useState<PublicStatusPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = () => {
      fetch(`/api/public/status/${userId}`)
        .then((r) => r.json())
        .then((res: { success: boolean; data?: PublicStatusPayload; message?: string }) => {
          if (res.success && res.data) setData(res.data);
          else setError(res.message || "Status page unavailable");
        })
        .catch(() => setError("Failed to load status page"));
    };
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [userId]);

  if (error) return <div className="py-24 text-center text-rose-500">{error}</div>;
  if (!data) return <div className="py-24 text-center text-slate-400">Loading...</div>;

  const allUp = data.monitors.every((m) => m.status === "up") && data.agents.every((a) => a.status === "active");

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/logo.svg" alt="Nebula-probe" className="h-10 w-10 rounded-xl" />
            <div>
              <h1 className="text-2xl font-bold">{data.title}</h1>
              <p className="text-sm text-slate-500">{data.description}</p>
            </div>
          </div>
          <Badge tone={allUp ? "emerald" : "amber"}>
            <CheckCircle2 className="h-3.5 w-3.5" />
            {allUp ? "All Systems Operational" : "Degraded Performance"}
          </Badge>
        </div>

        <Card>
          <h2 className="mb-4 flex items-center gap-2 font-semibold"><Globe className="h-4 w-4 text-sky-500" /> Websites & APIs</h2>
          <div className="space-y-3">
            {data.monitors.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-200/80 p-3 dark:border-slate-800">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-medium">{m.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-500">{formatMs(m.response_ms)}</span>
                    <Badge tone={m.status === "up" ? "emerald" : "rose"}>{m.status}</Badge>
                  </div>
                </div>
                <div className="flex gap-1">
                  {(m.daily.length ? m.daily : [{ date: "today", availability: m.status === "up" ? 100 : 0 }]).map((d) => (
                    <div
                      key={d.date}
                      title={`${d.date}: ${d.availability}%`}
                      className={`h-4 flex-1 rounded-sm ${d.availability >= 99 ? "bg-emerald-500" : d.availability >= 90 ? "bg-amber-500" : "bg-rose-500"}`}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="mb-4 flex items-center gap-2 font-semibold"><Server className="h-4 w-4 text-indigo-500" /> Infrastructure Nodes</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {data.agents.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">{a.name}</span>
                  <Badge tone={a.status === "active" ? "emerald" : "rose"}>{a.status}</Badge>
                </div>
                <div className="text-slate-500">
                  CPU {a.latest ? `${a.latest.cpuUsage.toFixed(1)}%` : "-"} · MEM {a.latest ? `${a.latest.memUsageRate.toFixed(1)}%` : "-"} · NET {a.latest ? formatRate(a.latest.rxRate + a.latest.txRate) : "-"} · Uptime {formatUptime(a.latest?.uptime ?? a.uptime)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
