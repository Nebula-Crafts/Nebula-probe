import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Button, Card, ConfirmDialog, Modal } from "@/components/ui";
import { HostProbeCard, type HostProbeCardData } from "@/components/HostProbeCard";
import { AgentEditModal } from "@/components/AgentEditModal";
import { AlertOverrideModal } from "@/components/AlertOverrideModal";

export default function Agents() {
  const { t, toast, liveFrames, liveRevision } = useApp();
  const [agents, setAgents] = useState<HostProbeCardData[]>([]);
  const [groupFilter, setGroupFilter] = useState("__ALL__");
  const [addOpen, setAddOpen] = useState(false);
  const [token, setToken] = useState("");
  const [editing, setEditing] = useState<HostProbeCardData | null>(null);
  const [alertTarget, setAlertTarget] = useState<HostProbeCardData | null>(null);
  const [deleting, setDeleting] = useState<HostProbeCardData | null>(null);

  const load = useCallback(() => {
    apiFetch<{ agents: HostProbeCardData[] }>("/api/agents")
      .then((res) => setAgents(res.agents))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load, liveRevision]);

  const groups = useMemo(() => {
    const names = new Set<string>();
    let hasUngrouped = false;
    for (const a of agents) {
      if (a.groupName) names.add(a.groupName);
      else hasUngrouped = true;
    }
    return { names: [...names], hasUngrouped };
  }, [agents]);

  const visibleAgents = useMemo(() => {
    if (groupFilter === "__ALL__") return agents;
    if (groupFilter === "__UNGROUPED__") return agents.filter((a) => !a.groupName);
    return agents.filter((a) => a.groupName === groupFilter);
  }, [agents, groupFilter]);

  async function openInstall() {
    setAddOpen(true);
    try {
      const res = await apiFetch<{ token: string }>("/api/agents/token", { method: "POST" });
      setToken(res.token);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Token generation failed", "error");
    }
  }

  async function moveAgent(id: number, delta: -1 | 1) {
    const idx = agents.findIndex((a) => a.id === id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= agents.length) return;
    const reordered = [...agents];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    setAgents(reordered);
    await apiFetch("/api/agents/layout", {
      method: "PUT",
      body: JSON.stringify({
        items: reordered.map((a, i) => ({ id: a.id, groupName: a.groupName ?? null, sortOrder: i })),
      }),
    }).catch(load);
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

      {groups.names.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={groupFilter === "__ALL__" ? "primary" : "secondary"} onClick={() => setGroupFilter("__ALL__")}>
            {t("agent.allGroups")} ({agents.length})
          </Button>
          {groups.names.map((g) => (
            <Button key={g} size="sm" variant={groupFilter === g ? "primary" : "secondary"} onClick={() => setGroupFilter(g)}>
              {g} ({agents.filter((a) => a.groupName === g).length})
            </Button>
          ))}
          {groups.hasUngrouped && (
            <Button size="sm" variant={groupFilter === "__UNGROUPED__" ? "primary" : "secondary"} onClick={() => setGroupFilter("__UNGROUPED__")}>
              {t("agent.ungrouped")} ({agents.filter((a) => !a.groupName).length})
            </Button>
          )}
        </div>
      )}

      {!visibleAgents.length ? (
        <Card className="py-12 text-center text-sm text-slate-400">{t("common.empty")}</Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {visibleAgents.map((a, idx) => (
            <HostProbeCard
              key={a.id}
              host={a}
              frames={liveFrames[a.id] ?? (a.latest ? [a.latest] : [])}
              onEdit={setEditing}
              onAlertRule={setAlertTarget}
              onMoveUp={groupFilter === "__ALL__" && idx > 0 ? (id) => void moveAgent(id, -1) : undefined}
              onMoveDown={groupFilter === "__ALL__" && idx < visibleAgents.length - 1 ? (id) => void moveAgent(id, 1) : undefined}
              onDelete={setDeleting}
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

      <AgentEditModal agent={editing} onClose={() => setEditing(null)} onSaved={load} />

      <AlertOverrideModal
        open={Boolean(alertTarget)}
        scope="agent"
        targetId={alertTarget?.id ?? null}
        targetName={alertTarget?.name ?? ""}
        onClose={() => setAlertTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t("agent.confirmDeleteTitle")}
        message={t("agent.confirmDeleteMsg")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await apiFetch(`/api/agents/${deleting.id}`, { method: "DELETE" });
          toast(t("agent.removed"));
          setDeleting(null);
          load();
        }}
      />
    </div>
  );
}
