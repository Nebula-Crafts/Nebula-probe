import React, { useCallback, useEffect, useState } from "react";
import { Bell, FileText, History, Pencil, Plus, Send, Sliders, Trash2 } from "lucide-react";
import {
  CHANNEL_TYPES,
  type AgentAlertRule,
  type ChannelType,
  type MonitorAlertRule,
} from "@shared/contracts";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, ConfirmDialog, Input, Modal, Select, Switch, Textarea } from "@/components/ui";
import type { I18nKey } from "@/lib/i18n";

interface ChannelRow {
  id: number;
  name: string;
  type: ChannelType;
  config: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
}

interface TemplateRow {
  id: number;
  name: string;
  type: "monitor" | "agent" | "security" | "ports";
  subject: string;
  content: string;
  isDefault: number;
}

interface HistoryRow {
  id: number;
  type: string;
  targetId: number | null;
  channelId: number | null;
  status: "sent" | "failed";
  subject: string;
  content: string;
  error: string | null;
  sentAt: string;
}

interface NotificationBundle {
  channels: ChannelRow[];
  templates: TemplateRow[];
  rules: { monitor: MonitorAlertRule; agent: AgentAlertRule };
  history: HistoryRow[];
}

type SubTab = "rules" | "channels" | "templates" | "history";

const TEMPLATE_VARS: Record<TemplateRow["type"], string[]> = {
  monitor: ["${name}", "${url}", "${status}", "${previous_status}", "${response_time}", "${status_code}", "${error}", "${time}"],
  agent: ["${name}", "${hostname}", "${status}", "${details}", "${time}"],
  security: ["${name}", "${attack_type}", "${severity}", "${source_ip}", "${path}", "${rule_name}", "${hit_count}", "${time}"],
  ports: ["${name}", "${details}", "${time}"],
};

export function NotificationCenter() {
  const { t, toast } = useApp();
  const [subTab, setSubTab] = useState<SubTab>("rules");
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [monRule, setMonRule] = useState<MonitorAlertRule>({
    enabled: false,
    onDown: true,
    onRecovery: true,
    channels: [],
  });
  const [agentRule, setAgentRule] = useState<AgentAlertRule>({
    enabled: false,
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
  });
  const [savingRules, setSavingRules] = useState(false);

  // Channel modal state
  const [chModalOpen, setChModalOpen] = useState(false);
  const [editingChId, setEditingChId] = useState<number | null>(null);
  const [chName, setChName] = useState("");
  const [chType, setChType] = useState<ChannelType>("telegram");
  const [chEnabled, setChEnabled] = useState(true);
  const [chTarget, setChTarget] = useState("");
  const [chSecret, setChSecret] = useState("");
  const [chFromName, setChFromName] = useState("Nebula-probe");
  const [chRecipients, setChRecipients] = useState("");
  const [testingChId, setTestingChId] = useState<number | null>(null);
  const [deletingCh, setDeletingCh] = useState<ChannelRow | null>(null);

  // Template modal state
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTplId, setEditingTplId] = useState<number | null>(null);
  const [tplForm, setTplForm] = useState<{ name: string; type: TemplateRow["type"]; subject: string; content: string }>({
    name: "",
    type: "agent",
    subject: "",
    content: "",
  });

  const load = useCallback(() => {
    apiFetch<NotificationBundle>("/api/notifications")
      .then((r) => {
        setChannels(r.channels);
        setTemplates(r.templates);
        setHistory(r.history);
        setMonRule(r.rules.monitor);
        setAgentRule(r.rules.agent);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const channelLabel = (type: ChannelType) => t(`ch.${type}` as I18nKey);

  function openNewChannel() {
    setEditingChId(null);
    setChName("");
    setChType("telegram");
    setChEnabled(true);
    setChTarget("");
    setChSecret("");
    setChFromName("Nebula-probe");
    setChRecipients("");
    setChModalOpen(true);
  }

  function openEditChannel(ch: ChannelRow) {
    setEditingChId(ch.id);
    setChName(ch.name);
    setChType(ch.type);
    setChEnabled(ch.enabled);
    setChSecret("");
    if (ch.type === "telegram") {
      setChTarget(String(ch.config.chatId ?? ""));
    } else if (ch.type === "resend") {
      setChTarget(String(ch.config.from ?? ""));
      setChFromName(String(ch.config.fromName ?? "Nebula-probe"));
      const toList = Array.isArray(ch.config.to) ? (ch.config.to as string[]).join(", ") : "";
      setChRecipients(toList);
    } else {
      setChTarget(String(ch.config.webhookUrl ?? ""));
    }
    setChModalOpen(true);
  }

  async function saveChannel(e: React.FormEvent) {
    e.preventDefault();
    const toList = chRecipients
      .split(/[,\n;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const config =
      chType === "telegram"
        ? { type: "telegram", botToken: chSecret, chatId: chTarget.trim() }
        : chType === "resend"
          ? {
              type: "resend",
              apiKey: chSecret,
              from: chTarget.trim(),
              fromName: chFromName.trim() || "Nebula-probe",
              to: toList.length ? toList : [chTarget.trim()],
            }
          : chType === "feishu"
            ? { type: "feishu", webhookUrl: chTarget.trim(), secret: chSecret || undefined }
            : { type: "wecom", webhookUrl: chTarget.trim() };

    try {
      if (editingChId) {
        await apiFetch(`/api/notifications/channels/${editingChId}`, {
          method: "PUT",
          body: JSON.stringify({ name: chName, enabled: chEnabled, config }),
        });
        toast(t("set.channelUpdated"));
      } else {
        await apiFetch("/api/notifications/channels", {
          method: "POST",
          body: JSON.stringify({ name: chName, enabled: chEnabled, config }),
        });
        toast(t("set.channelAdded"));
      }
      setChModalOpen(false);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function toggleChannelEnabled(ch: ChannelRow, enabled: boolean) {
    try {
      await apiFetch(`/api/notifications/channels/${ch.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: ch.name, enabled, config: { type: ch.type, ...ch.config } }),
      });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function testChannel(chId: number) {
    setTestingChId(chId);
    try {
      await apiFetch(`/api/notifications/channels/${chId}/test`, { method: "POST" });
      toast(t("set.channelTestOk"));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Test failed", "error");
    } finally {
      setTestingChId(null);
    }
  }

  async function saveGlobalRules() {
    setSavingRules(true);
    try {
      await apiFetch("/api/notifications/rules/global", {
        method: "PUT",
        body: JSON.stringify({ monitor: monRule, agent: agentRule }),
      });
      toast(t("set.rulesSaved"));
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSavingRules(false);
    }
  }

  function openNewTemplate() {
    setEditingTplId(null);
    setTplForm({ name: "", type: "agent", subject: "[Nebula-probe] ${name}", content: "${details}\n${time}" });
    setTplModalOpen(true);
  }

  function openEditTemplate(tpl: TemplateRow) {
    setEditingTplId(tpl.id);
    setTplForm({ name: tpl.name, type: tpl.type, subject: tpl.subject, content: tpl.content });
    setTplModalOpen(true);
  }

  async function saveTemplate(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingTplId) {
        await apiFetch(`/api/notifications/templates/${editingTplId}`, {
          method: "PUT",
          body: JSON.stringify(tplForm),
        });
      } else {
        await apiFetch("/api/notifications/templates", {
          method: "POST",
          body: JSON.stringify(tplForm),
        });
      }
      toast(t("set.tplSaved"));
      setTplModalOpen(false);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    }
  }

  const toggleBoundChannel = (target: "monitor" | "agent", chId: number) => {
    if (target === "monitor") {
      setMonRule((r) => ({
        ...r,
        channels: r.channels.includes(chId) ? r.channels.filter((x) => x !== chId) : [...r.channels, chId],
      }));
    } else {
      setAgentRule((r) => ({
        ...r,
        channels: r.channels.includes(chId) ? r.channels.filter((x) => x !== chId) : [...r.channels, chId],
      }));
    }
  };

  const subTabs: Array<{ id: SubTab; label: string; icon: React.ReactNode; count?: number }> = [
    { id: "rules", label: t("set.tabRules"), icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: "channels", label: t("set.tabChannels"), icon: <Bell className="h-3.5 w-3.5" />, count: channels.length },
    { id: "templates", label: t("set.tabTemplates"), icon: <FileText className="h-3.5 w-3.5" />, count: templates.length },
    { id: "history", label: t("set.tabHistory"), icon: <History className="h-3.5 w-3.5" />, count: history.length },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-200/80 bg-white/80 p-1 dark:border-white/[0.08] dark:bg-slate-900/80">
          {subTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                subTab === item.id
                  ? "bg-sky-500 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className={`rounded-full px-1.5 py-0.2 text-[10px] ${subTab === item.id ? "bg-white/20" : "bg-slate-200/80 dark:bg-white/10"}`}>
                  {item.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {subTab === "channels" && (
          <Button size="sm" onClick={openNewChannel}>
            <Plus className="h-4 w-4" /> {t("set.addChannel")}
          </Button>
        )}
        {subTab === "templates" && (
          <Button size="sm" onClick={openNewTemplate}>
            <Plus className="h-4 w-4" /> {t("set.tplAdd")}
          </Button>
        )}
      </div>

      {/* Sub-tab 1: Global Alert Rules */}
      {subTab === "rules" && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Website Global Alert Rules */}
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{t("set.monRuleTitle")}</h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t("set.monRuleSub")}</p>
                </div>
                <Switch checked={monRule.enabled} onChange={(v) => setMonRule({ ...monRule, enabled: v })} label={t("set.ruleEnabled")} />
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3.5 sm:grid-cols-2 dark:border-white/[0.06] dark:bg-slate-950/50">
                <Switch checked={monRule.onDown} onChange={(v) => setMonRule({ ...monRule, onDown: v })} label={t("set.onDown")} />
                <Switch checked={monRule.onRecovery} onChange={(v) => setMonRule({ ...monRule, onRecovery: v })} label={t("set.onRecovery")} />
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-slate-500">{t("set.bindChannels")}</div>
                {!channels.length ? (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-600 dark:text-amber-300">
                    {t("set.noChannelsHint")}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {channels.map((ch) => {
                      const active = monRule.channels.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => toggleBoundChannel("monitor", ch.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                            active
                              ? "border-sky-500/60 bg-sky-500/15 text-sky-600 dark:text-sky-300"
                              : "border-slate-200/90 text-slate-500 hover:border-slate-300 dark:border-white/10 dark:text-slate-400"
                          }`}
                        >
                          <span>{ch.name}</span>
                          <Badge tone="slate">{channelLabel(ch.type)}</Badge>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

            {/* Host Global Alert Rules */}
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{t("set.agentRuleTitle")}</h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t("set.agentRuleSub")}</p>
                </div>
                <Switch checked={agentRule.enabled} onChange={(v) => setAgentRule({ ...agentRule, enabled: v })} label={t("set.ruleEnabled")} />
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3.5 sm:grid-cols-2 dark:border-white/[0.06] dark:bg-slate-950/50">
                <Switch checked={agentRule.onOffline} onChange={(v) => setAgentRule({ ...agentRule, onOffline: v })} label={t("set.onOffline")} />
                <Switch checked={agentRule.onRecovery} onChange={(v) => setAgentRule({ ...agentRule, onRecovery: v })} label={t("set.onRecovery")} />
                <Switch checked={agentRule.onSecurity} onChange={(v) => setAgentRule({ ...agentRule, onSecurity: v })} label={t("set.onSecurity")} />
                <Switch checked={agentRule.onPortChange} onChange={(v) => setAgentRule({ ...agentRule, onPortChange: v })} label={t("set.onPortChange")} />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/[0.08]">
                  <Switch checked={agentRule.onCpu} onChange={(v) => setAgentRule({ ...agentRule, onCpu: v })} label={t("set.onCpu")} />
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={agentRule.cpuThreshold}
                      onChange={(e) => setAgentRule({ ...agentRule, cpuThreshold: Number(e.target.value) })}
                      className="py-1 font-mono text-xs"
                    />
                    <span className="text-xs text-slate-400">%</span>
                  </div>
                </div>
                <div className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/[0.08]">
                  <Switch checked={agentRule.onMemory} onChange={(v) => setAgentRule({ ...agentRule, onMemory: v })} label={t("set.onMemory")} />
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={agentRule.memoryThreshold}
                      onChange={(e) => setAgentRule({ ...agentRule, memoryThreshold: Number(e.target.value) })}
                      className="py-1 font-mono text-xs"
                    />
                    <span className="text-xs text-slate-400">%</span>
                  </div>
                </div>
                <div className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/[0.08]">
                  <Switch checked={agentRule.onDisk} onChange={(v) => setAgentRule({ ...agentRule, onDisk: v })} label={t("set.onDisk")} />
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={agentRule.diskThreshold}
                      onChange={(e) => setAgentRule({ ...agentRule, diskThreshold: Number(e.target.value) })}
                      className="py-1 font-mono text-xs"
                    />
                    <span className="text-xs text-slate-400">%</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-medium text-slate-500">{t("set.cooldownSec")}</label>
                <Input
                  type="number"
                  min={30}
                  max={86400}
                  value={agentRule.cooldownSec}
                  onChange={(e) => setAgentRule({ ...agentRule, cooldownSec: Number(e.target.value) })}
                  className="w-32 py-1.5 font-mono text-xs"
                />
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-slate-500">{t("set.bindChannels")}</div>
                {!channels.length ? (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-600 dark:text-amber-300">
                    {t("set.noChannelsHint")}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {channels.map((ch) => {
                      const active = agentRule.channels.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => toggleBoundChannel("agent", ch.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                            active
                              ? "border-sky-500/60 bg-sky-500/15 text-sky-600 dark:text-sky-300"
                              : "border-slate-200/90 text-slate-500 hover:border-slate-300 dark:border-white/10 dark:text-slate-400"
                          }`}
                        >
                          <span>{ch.name}</span>
                          <Badge tone="slate">{channelLabel(ch.type)}</Badge>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          </div>

          <div className="flex justify-end">
            <Button disabled={savingRules} onClick={saveGlobalRules}>
              {t("common.save")}
            </Button>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Notification Channels */}
      {subTab === "channels" && (
        <Card>
          {!channels.length ? (
            <div className="py-12 text-center text-sm text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="space-y-2.5">
              {channels.map((ch) => (
                <div
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm dark:border-white/[0.08] dark:bg-slate-950/50"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Switch checked={ch.enabled} onChange={(v) => toggleChannelEnabled(ch, v)} />
                    <span className="truncate font-semibold">{ch.name}</span>
                    <Badge tone="sky">{channelLabel(ch.type)}</Badge>
                    <Badge tone={ch.enabled ? "emerald" : "slate"}>{ch.enabled ? t("common.enabled") : t("common.disabled")}</Badge>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" disabled={testingChId === ch.id} onClick={() => testChannel(ch.id)}>
                      <Send className="h-3.5 w-3.5" /> {t("set.channelTest")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEditChannel(ch)} title={t("common.edit")}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeletingCh(ch)} title={t("common.delete")}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Sub-tab 3: Notification Templates */}
      {subTab === "templates" && (
        <div className="grid gap-4 md:grid-cols-2">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="flex flex-col justify-between gap-3 p-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{tpl.name}</span>
                    <Badge tone="sky">{t(`set.tplType.${tpl.type}` as I18nKey)}</Badge>
                    {tpl.isDefault === 1 && <Badge tone="slate">{t("sec.builtinTag")}</Badge>}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEditTemplate(tpl)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {tpl.isDefault === 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          apiFetch(`/api/notifications/templates/${tpl.id}`, { method: "DELETE" })
                            .then(() => {
                              toast(t("set.tplDeleted"));
                              load();
                            })
                            .catch(() => {})
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100/90 px-2.5 py-1.5 font-mono text-xs text-slate-700 dark:bg-slate-950/70 dark:text-slate-300">
                  {tpl.subject}
                </div>
                <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200/70 p-2.5 font-mono text-[11px] text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
                  {tpl.content}
                </pre>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Sub-tab 4: Delivery History */}
      {subTab === "history" && (
        <Card>
          {!history.length ? (
            <div className="py-12 text-center text-sm text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-white/[0.08]">
                  <tr>
                    <th className="py-2 pr-4">时间</th>
                    <th className="py-2 pr-4">类型</th>
                    <th className="py-2 pr-4">标题</th>
                    <th className="py-2 pr-4">状态</th>
                    <th className="py-2">错误信息</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="tabular-nums py-2.5 pr-4 font-mono text-slate-500">{new Date(h.sentAt).toLocaleString()}</td>
                      <td className="py-2.5 pr-4">
                        <Badge tone="violet">{t(`set.tplType.${h.type}` as I18nKey)}</Badge>
                      </td>
                      <td className="max-w-xs truncate py-2.5 pr-4 font-medium" title={h.content}>
                        {h.subject}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge tone={h.status === "sent" ? "emerald" : "rose"}>
                          {h.status === "sent" ? t("set.histSent") : t("set.histFailed")}
                        </Badge>
                      </td>
                      <td className="max-w-xs truncate py-2.5 text-rose-500">{h.error || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Channel Create / Edit Modal */}
      <Modal
        open={chModalOpen}
        title={editingChId ? t("set.editChannel") : t("set.addChannel")}
        onClose={() => setChModalOpen(false)}
      >
        <form onSubmit={saveChannel} className="space-y-3">
          <Input value={chName} onChange={(e) => setChName(e.target.value)} placeholder={t("set.channelName")} required />
          <Select
            className="w-full"
            value={chType}
            onChange={(val) => setChType(val as ChannelType)}
            options={CHANNEL_TYPES.map((type) => ({ value: type, label: channelLabel(type) }))}
          />
          {chType === "resend" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input type="email" value={chTarget} onChange={(e) => setChTarget(e.target.value)} placeholder={t("set.emailFrom")} required />
                <Input value={chFromName} onChange={(e) => setChFromName(e.target.value)} placeholder={t("set.emailFromName")} />
              </div>
              <Input value={chRecipients} onChange={(e) => setChRecipients(e.target.value)} placeholder={t("set.emailTo")} required />
              <Input
                type="password"
                value={chSecret}
                onChange={(e) => setChSecret(e.target.value)}
                placeholder={t("set.resendKey")}
                required={!editingChId}
              />
            </>
          ) : (
            <>
              <Input
                value={chTarget}
                onChange={(e) => setChTarget(e.target.value)}
                placeholder={chType === "telegram" ? t("set.chatId") : t("set.webhookUrl")}
                required
              />
              {chType !== "wecom" && (
                <Input
                  type="password"
                  value={chSecret}
                  onChange={(e) => setChSecret(e.target.value)}
                  placeholder={chType === "telegram" ? t("set.botToken") : t("set.signSecret")}
                  required={chType === "telegram" && !editingChId}
                />
              )}
            </>
          )}
          <Switch checked={chEnabled} onChange={setChEnabled} label={t("common.enabled")} />
          <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setChModalOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm">
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Template Create / Edit Modal */}
      <Modal
        open={tplModalOpen}
        title={editingTplId ? t("common.edit") : t("set.tplAdd")}
        onClose={() => setTplModalOpen(false)}
      >
        <form onSubmit={saveTemplate} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} placeholder="模板名称" required />
            <Select
              className="w-full"
              value={tplForm.type}
              onChange={(val) => setTplForm({ ...tplForm, type: val as TemplateRow["type"] })}
              options={(["monitor", "agent", "security", "ports"] as const).map((tp) => ({
                value: tp,
                label: t(`set.tplType.${tp}` as I18nKey),
              }))}
            />
          </div>
          <Input value={tplForm.subject} onChange={(e) => setTplForm({ ...tplForm, subject: e.target.value })} placeholder={t("set.tplSubject")} required />
          <Textarea rows={5} value={tplForm.content} onChange={(e) => setTplForm({ ...tplForm, content: e.target.value })} placeholder={t("set.tplContent")} required className="font-mono text-xs" />
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_VARS[tplForm.type].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setTplForm((f) => ({ ...f, content: `${f.content}${v}` }))}
                className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-600 hover:bg-sky-500/20 dark:text-sky-300"
              >
                {v}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setTplModalOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm">
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingCh)}
        title={t("common.delete")}
        message={t("set.confirmDeleteChannel")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setDeletingCh(null)}
        onConfirm={async () => {
          if (!deletingCh) return;
          await apiFetch(`/api/notifications/channels/${deletingCh.id}`, { method: "DELETE" });
          toast(t("set.channelDeleted"));
          setDeletingCh(null);
          load();
        }}
      />
    </div>
  );
}
