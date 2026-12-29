import { useCallback, useEffect, useState } from "react";
import { Copy, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Button, Card, Modal } from "@/components/ui";
import { HostProbeCard, type HostProbeCardData } from "@/components/HostProbeCard";

export default function Agents() {
  const { t, toast, liveFrames, liveRevision } = useApp();
  const [agents, setAgents] = useState<HostProbeCardData[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [token, setToken] = useState("");

  const load = useCallback(() => {
    apiFetch<{ agents: HostProbeCardData[] }>("/api/agents")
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
    toast(t("agent.removed"));
    load();
  }

  const installCmd = `curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- --server "${window.location.origin}" --token "${token || "<GENERATING>"}"`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("agent.title")}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t("agent.subtitle")}</p>
        </div>
        <Button onClick={openInstall}>
          <Plus className="h-4 w-4" /> {t("agent.add")}
        </Button>
      </div>

      {!agents.length ? (
        <Card className="py-12 text-center text-sm text-slate-400">{t("common.empty")}</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((a) => (
            <HostProbeCard
              key={a.id}
              host={a}
              frames={liveFrames[a.id] ?? (a.latest ? [a.latest] : [])}
              onDelete={removeAgent}
            />
          ))}
        </div>
      )}

      <Modal open={addOpen} title={t("agent.add")} subtitle={t("agent.addSub")} onClose={() => setAddOpen(false)}>
        <div className="space-y-4 text-sm">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t("agent.installHint")}</p>
          <pre className="overflow-x-auto rounded-xl border border-sky-500/20 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-sky-300">
            {installCmd}
          </pre>
          <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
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
