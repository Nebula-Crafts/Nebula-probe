import { useEffect, useState } from "react";
import type { AgentAlertRule, ChannelType, MonitorAlertRule } from "@shared/contracts";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Input, Modal, Switch } from "@/components/ui";
import type { I18nKey } from "@/lib/i18n";

interface ChannelOption {
  id: number;
  name: string;
  type: ChannelType;
  enabled: boolean;
}

const DEFAULT_MONITOR_RULE: MonitorAlertRule = {
  enabled: true,
  onDown: true,
  onRecovery: true,
  channels: [],
};

const DEFAULT_AGENT_RULE: AgentAlertRule = {
  enabled: true,
  onOffline: true,
  onRecovery: true,
  onCpu: true,
  cpuThreshold: 85,
  onMemory: true,
  memoryThreshold: 85,
  onDisk: true,
  diskThreshold: 90,
  cooldownSec: 300,
  onSecurity: true,
  onPortChange: true,
  channels: [],
};

export function AlertOverrideModal({
  open,
  scope,
  targetId,
  targetName,
  onClose,
}: {
  open: boolean;
  scope: "monitor" | "agent";
  targetId: number | null;
  targetName: string;
  onClose: () => void;
}) {
  const { t, toast } = useApp();
  const [mode, setMode] = useState<"inherit" | "off" | "custom">("inherit");
  const [monRule, setMonRule] = useState<MonitorAlertRule>(DEFAULT_MONITOR_RULE);
  const [agentRule, setAgentRule] = useState<AgentAlertRule>(DEFAULT_AGENT_RULE);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !targetId) return;
    apiFetch<{ channels: ChannelOption[] }>("/api/notifications")
      .then((res) => setChannels(res.channels))
      .catch(() => {});
    apiFetch<{ override: { mode: "inherit" | "off" | "custom"; rules: MonitorAlertRule | AgentAlertRule } }>(
      `/api/notifications/rules/${scope}/${targetId}`
    )
      .then((res) => {
        setMode(res.override.mode);
        if (scope === "monitor") {
          setMonRule({ ...DEFAULT_MONITOR_RULE, ...(res.override.rules as Partial<MonitorAlertRule>) });
        } else {
          setAgentRule({ ...DEFAULT_AGENT_RULE, ...(res.override.rules as Partial<AgentAlertRule>) });
        }
      })
      .catch(() => {});
  }, [open, scope, targetId]);

  const toggleChannel = (id: number) => {
    if (scope === "monitor") {
      setMonRule((r) => ({
        ...r,
        channels: r.channels.includes(id) ? r.channels.filter((x) => x !== id) : [...r.channels, id],
      }));
    } else {
      setAgentRule((r) => ({
        ...r,
        channels: r.channels.includes(id) ? r.channels.filter((x) => x !== id) : [...r.channels, id],
      }));
    }
  };

  async function save() {
    if (!targetId) return;
    setSaving(true);
    try {
      const payload =
        mode === "custom"
          ? { mode: "custom", rules: scope === "monitor" ? monRule : agentRule }
          : { mode };
      await apiFetch(`/api/notifications/rules/${scope}/${targetId}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast(t("set.overrideSaved"));
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    } finally {
      setSaving(false);
    }
  }

  const activeChannels = scope === "monitor" ? monRule.channels : agentRule.channels;

  return (
    <Modal
      open={open}
      title={`${t("set.overrideTitle")} · ${targetName}`}
      subtitle={t("set.overrideSub")}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-1 dark:border-white/10 dark:bg-slate-950/60">
          {(
            [
              ["inherit", t("set.overrideInherit")],
              ["off", t("set.overrideOff")],
              ["custom", t("set.overrideCustom")],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMode(key)}
              className={`rounded-lg py-1.5 text-xs font-medium transition ${
                mode === key
                  ? "bg-sky-500 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "custom" && (
          <div className="space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-slate-950/50">
            {scope === "monitor" ? (
              <div className="space-y-3">
                <Switch checked={monRule.enabled} onChange={(v) => setMonRule({ ...monRule, enabled: v })} label={t("set.ruleEnabled")} />
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <Switch checked={monRule.onDown} onChange={(v) => setMonRule({ ...monRule, onDown: v })} label={t("set.onDown")} />
                  <Switch checked={monRule.onRecovery} onChange={(v) => setMonRule({ ...monRule, onRecovery: v })} label={t("set.onRecovery")} />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <Switch checked={agentRule.enabled} onChange={(v) => setAgentRule({ ...agentRule, enabled: v })} label={t("set.ruleEnabled")} />
                <div className="grid grid-cols-2 gap-3">
                  <Switch checked={agentRule.onOffline} onChange={(v) => setAgentRule({ ...agentRule, onOffline: v })} label={t("set.onOffline")} />
                  <Switch checked={agentRule.onRecovery} onChange={(v) => setAgentRule({ ...agentRule, onRecovery: v })} label={t("set.onRecovery")} />
                  <Switch checked={agentRule.onSecurity} onChange={(v) => setAgentRule({ ...agentRule, onSecurity: v })} label={t("set.onSecurity")} />
                  <Switch checked={agentRule.onPortChange} onChange={(v) => setAgentRule({ ...agentRule, onPortChange: v })} label={t("set.onPortChange")} />
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1.5 rounded-lg border border-slate-200/70 p-2.5 dark:border-white/[0.06]">
                    <Switch checked={agentRule.onCpu} onChange={(v) => setAgentRule({ ...agentRule, onCpu: v })} label="CPU (%)" />
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={agentRule.cpuThreshold}
                      onChange={(e) => setAgentRule({ ...agentRule, cpuThreshold: Number(e.target.value) })}
                      className="py-1 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5 rounded-lg border border-slate-200/70 p-2.5 dark:border-white/[0.06]">
                    <Switch checked={agentRule.onMemory} onChange={(v) => setAgentRule({ ...agentRule, onMemory: v })} label={`${t("agent.mem")} (%)`} />
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={agentRule.memoryThreshold}
                      onChange={(e) => setAgentRule({ ...agentRule, memoryThreshold: Number(e.target.value) })}
                      className="py-1 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5 rounded-lg border border-slate-200/70 p-2.5 dark:border-white/[0.06]">
                    <Switch checked={agentRule.onDisk} onChange={(v) => setAgentRule({ ...agentRule, onDisk: v })} label={`${t("agent.disk")} (%)`} />
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={agentRule.diskThreshold}
                      onChange={(e) => setAgentRule({ ...agentRule, diskThreshold: Number(e.target.value) })}
                      className="py-1 font-mono text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">{t("set.cooldownSec")}</label>
                  <Input
                    type="number"
                    min={30}
                    max={86400}
                    value={agentRule.cooldownSec}
                    onChange={(e) => setAgentRule({ ...agentRule, cooldownSec: Number(e.target.value) })}
                    className="max-w-44 py-1.5 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            <div className="border-t border-slate-200/70 pt-3 dark:border-white/[0.08]">
              <div className="mb-2 text-xs font-medium text-slate-500">{t("set.bindChannels")}</div>
              {!channels.length ? (
                <div className="text-xs text-amber-500">{t("set.noChannelsHint")}</div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {channels.map((ch) => {
                    const checked = activeChannels.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleChannel(ch.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition ${
                          checked
                            ? "border-sky-500/60 bg-sky-500/15 text-sky-600 dark:text-sky-300"
                            : "border-slate-200/90 text-slate-500 hover:border-slate-300 dark:border-white/10 dark:text-slate-400"
                        }`}
                      >
                        <span>{ch.name}</span>
                        <Badge tone="slate">{t(`ch.${ch.type}` as I18nKey)}</Badge>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={save}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
