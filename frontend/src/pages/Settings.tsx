import React, { useCallback, useEffect, useState } from "react";
import { Bell, Database, ExternalLink, Globe, Plus, Trash2, Users } from "lucide-react";
import { CHANNEL_TYPES, type ChannelType } from "@shared/contracts";
import { apiFetch, decryptBackupFile, encryptBackupBlob } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, Input, Select } from "@/components/ui";
import type { I18nKey } from "@/lib/i18n";

type Tab = "notifications" | "status" | "backup" | "users";

export default function Settings() {
  const { user, t, toast, logout } = useApp();
  const [tab, setTab] = useState<Tab>("notifications");

  const [channels, setChannels] = useState<Array<{ id: number; name: string; type: ChannelType; enabled: boolean }>>([]);
  const [chName, setChName] = useState("");
  const [chType, setChType] = useState<ChannelType>("telegram");
  const [chTarget, setChTarget] = useState("");
  const [chSecret, setChSecret] = useState("");

  const [statusCfg, setStatusCfg] = useState({ title: "Nebula-probe Status", description: "", monitorIds: [] as number[], agentIds: [] as number[] });
  const [allMonitors, setAllMonitors] = useState<Array<{ id: number; name: string }>>([]);
  const [allAgents, setAllAgents] = useState<Array<{ id: number; name: string }>>([]);

  const [backupPwd, setBackupPwd] = useState("");
  const [backupMode, setBackupMode] = useState<"full" | "compact">("full");
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  const [users, setUsers] = useState<Array<{ id: number; username: string; email: string | null; role: "admin" | "user" }>>([]);
  const [allowReg, setAllowReg] = useState(false);
  const [newUser, setNewUser] = useState({ username: "", password: "", role: "user" });
  const [pwdForm, setPwdForm] = useState({ currentPassword: "", newPassword: "" });

  const loadAll = useCallback(() => {
    apiFetch<{ channels: typeof channels }>("/api/notifications").then((r) => setChannels(r.channels)).catch(() => {});
    apiFetch<{ config: typeof statusCfg }>("/api/status/config").then((r) => setStatusCfg(r.config)).catch(() => {});
    apiFetch<{ monitors: typeof allMonitors }>("/api/monitors").then((r) => setAllMonitors(r.monitors)).catch(() => {});
    apiFetch<{ agents: typeof allAgents }>("/api/agents").then((r) => setAllAgents(r.agents)).catch(() => {});
    if (user?.role === "admin") {
      apiFetch<{ users: typeof users }>("/api/users").then((r) => setUsers(r.users)).catch(() => {});
      apiFetch<{ settings: { allowNewUserRegistration: boolean } }>("/api/settings")
        .then((r) => setAllowReg(r.settings.allowNewUserRegistration))
        .catch(() => {});
    }
  }, [user?.role]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const channelLabel = (type: ChannelType) => t(`ch.${type}` as I18nKey);

  async function addChannel(e: React.FormEvent) {
    e.preventDefault();
    const config =
      chType === "telegram"
        ? { type: "telegram", botToken: chSecret, chatId: chTarget }
        : chType === "resend"
          ? { type: "resend", apiKey: chSecret, from: chTarget, fromName: "Nebula-probe", to: [chTarget] }
          : chType === "feishu"
            ? { type: "feishu", webhookUrl: chTarget, secret: chSecret || undefined }
            : { type: "wecom", webhookUrl: chTarget };
    try {
      await apiFetch("/api/notifications/channels", { method: "POST", body: JSON.stringify({ name: chName, enabled: true, config }) });
      toast(t("set.channelAdded"));
      setChName("");
      setChTarget("");
      setChSecret("");
      loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function saveStatus(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/status/config", { method: "PUT", body: JSON.stringify(statusCfg) });
      toast(t("set.statusSaved"));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function exportBackup() {
    if (!backupPwd) return toast(t("set.backupPwdPlaceholder"), "error");
    try {
      const res = await apiFetch<{ snapshot: unknown }>("/api/backups/export", {
        method: "POST",
        body: JSON.stringify({ mode: backupMode, password: backupPwd }),
      });
      const blob = await encryptBackupBlob(res.snapshot, backupPwd);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nebula-probe-${backupMode}-${new Date().toISOString().slice(0, 10)}.nbak`;
      a.click();
      URL.revokeObjectURL(url);
      toast(t("set.backupDownloaded"));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function restoreBackup() {
    if (!restoreFile || !backupPwd) return toast(t("set.backupPwdPlaceholder"), "error");
    try {
      const snapshot = await decryptBackupFile(restoreFile, backupPwd);
      await apiFetch("/api/backups/restore", {
        method: "POST",
        body: JSON.stringify({ password: backupPwd, confirm: "REPLACE", snapshot }),
      });
      toast(t("set.backupRestored"));
      setTimeout(logout, 1000);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: "notifications", label: t("set.notifications"), icon: <Bell className="h-4 w-4" /> },
    { id: "status", label: t("set.statusPage"), icon: <Globe className="h-4 w-4" /> },
    { id: "backup", label: t("set.backup"), icon: <Database className="h-4 w-4" /> },
    { id: "users", label: t("set.users"), icon: <Users className="h-4 w-4" /> },
  ];

  const toggleId = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">{t("set.title")}</h1>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <Button key={item.id} variant={tab === item.id ? "primary" : "secondary"} size="sm" onClick={() => setTab(item.id)}>
            {item.icon} {item.label}
          </Button>
        ))}
      </div>

      {tab === "notifications" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="mb-3 font-semibold">{t("set.addChannel")}</h2>
            <form onSubmit={addChannel} className="space-y-3">
              <Input value={chName} onChange={(e) => setChName(e.target.value)} placeholder={t("set.channelName")} required />
              <Select
                className="w-full"
                value={chType}
                onChange={(val) => setChType(val as ChannelType)}
                options={CHANNEL_TYPES.map((type) => ({ value: type, label: channelLabel(type) }))}
              />
              <Input
                value={chTarget}
                onChange={(e) => setChTarget(e.target.value)}
                placeholder={chType === "telegram" ? t("set.chatId") : chType === "resend" ? t("set.emailAddr") : t("set.webhookUrl")}
                required
              />
              {chType !== "wecom" && (
                <Input
                  value={chSecret}
                  onChange={(e) => setChSecret(e.target.value)}
                  placeholder={chType === "telegram" ? t("set.botToken") : chType === "resend" ? t("set.resendKey") : t("set.signSecret")}
                  required={chType !== "feishu"}
                />
              )}
              <Button type="submit" size="sm"><Plus className="h-4 w-4" /> {t("set.addChannel")}</Button>
            </form>
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold">{t("set.configuredChannels")} ({channels.length})</h2>
            <div className="space-y-2">
              {!channels.length ? (
                <div className="py-8 text-center text-xs text-slate-400">{t("common.empty")}</div>
              ) : (
                channels.map((ch) => (
                  <div key={ch.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-white/[0.08]">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{ch.name}</span>
                      <Badge tone="sky">{channelLabel(ch.type)}</Badge>
                    </div>
                    <button
                      onClick={() => apiFetch(`/api/notifications/channels/${ch.id}`, { method: "DELETE" }).then(loadAll)}
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === "status" && (
        <Card>
          <form onSubmit={saveStatus} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{t("set.publicPageTitle")}</h2>
              {user && (
                <a href={`/status/public/${user.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-sky-500 hover:underline">
                  {t("set.openPublicPage")} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Input value={statusCfg.title} onChange={(e) => setStatusCfg({ ...statusCfg, title: e.target.value })} placeholder={t("set.pageTitlePlaceholder")} />
              <Input value={statusCfg.description} onChange={(e) => setStatusCfg({ ...statusCfg, description: e.target.value })} placeholder={t("set.pageDescPlaceholder")} />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <div className="mb-2 text-xs font-medium text-slate-500">{t("set.publishedMonitors")}</div>
                <div className="space-y-1.5">
                  {allMonitors.map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={statusCfg.monitorIds.includes(m.id)}
                        onChange={() => setStatusCfg({ ...statusCfg, monitorIds: toggleId(statusCfg.monitorIds, m.id) })}
                      />
                      {m.name}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-2 text-xs font-medium text-slate-500">{t("set.publishedAgents")}</div>
                <div className="space-y-1.5">
                  {allAgents.map((a) => (
                    <label key={a.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={statusCfg.agentIds.includes(a.id)}
                        onChange={() => setStatusCfg({ ...statusCfg, agentIds: toggleId(statusCfg.agentIds, a.id) })}
                      />
                      {a.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <Button type="submit">{t("common.save")}</Button>
          </form>
        </Card>
      )}

      {tab === "backup" && (
        <Card className="max-w-xl space-y-4">
          <h2 className="font-semibold">{t("set.backupTitle")}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t("set.backupDesc")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input type="password" value={backupPwd} onChange={(e) => setBackupPwd(e.target.value)} placeholder={t("set.backupPwdPlaceholder")} />
            <Select
              className="w-full"
              value={backupMode}
              onChange={(val) => setBackupMode(val as "full" | "compact")}
              options={[
                { value: "full", label: t("set.backupFull") },
                { value: "compact", label: t("set.backupCompact") },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={exportBackup}>{t("set.exportBackup")}</Button>
            <input type="file" accept=".nbak" onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)} className="text-xs" />
            <Button variant="danger" onClick={restoreBackup}>{t("set.restoreBackup")}</Button>
          </div>
        </Card>
      )}

      {tab === "users" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="font-semibold">{t("set.changePwd")}</h2>
            <Input type="password" value={pwdForm.currentPassword} onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })} placeholder={t("set.currentPwd")} />
            <Input type="password" value={pwdForm.newPassword} onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })} placeholder={t("set.newPwd")} />
            <Button
              size="sm"
              onClick={async () => {
                try {
                  await apiFetch("/api/users/me/password", { method: "POST", body: JSON.stringify(pwdForm) });
                  toast(t("set.pwdUpdated"));
                  setPwdForm({ currentPassword: "", newPassword: "" });
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Failed", "error");
                }
              }}
            >
              {t("set.updatePwd")}
            </Button>
          </Card>

          {user?.role === "admin" && (
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{t("set.usersAndReg")}</h2>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={allowReg}
                    onChange={async (e) => {
                      const next = e.target.checked;
                      await apiFetch("/api/settings", { method: "PUT", body: JSON.stringify({ allowNewUserRegistration: next }) });
                      setAllowReg(next);
                      toast(t("set.regUpdated"));
                    }}
                  />
                  {t("set.allowSignup")}
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Input value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} placeholder={t("auth.username")} />
                <Input type="password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} placeholder={t("auth.password")} />
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      await apiFetch("/api/users", { method: "POST", body: JSON.stringify(newUser) });
                      setNewUser({ username: "", password: "", role: "user" });
                      toast(t("set.userCreated"));
                      loadAll();
                    } catch (err) {
                      toast(err instanceof Error ? err.message : "Failed", "error");
                    }
                  }}
                >
                  {t("set.createUser")}
                </Button>
              </div>
              <div className="space-y-1.5 text-sm">
                {users.map((u) => (
                  <div key={u.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-white/[0.08]">
                    <span className="flex items-center gap-2">
                      {u.username}
                      <Badge tone={u.role === "admin" ? "sky" : "slate"}>
                        {u.role === "admin" ? t("role.admin") : t("role.user")}
                      </Badge>
                    </span>
                    {u.id !== user.id && (
                      <button onClick={() => apiFetch(`/api/users/${u.id}`, { method: "DELETE" }).then(loadAll)} className="text-rose-500">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
