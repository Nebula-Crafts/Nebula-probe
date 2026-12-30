import React, { useCallback, useEffect, useState } from "react";
import { Bell, Database, ExternalLink, Globe, Pencil, Trash2, Users } from "lucide-react";
import { USER_ROLES, type UserRole } from "@shared/contracts";
import { apiFetch, decryptBackupFile, encryptBackupBlob } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, ConfirmDialog, Input, Modal, Select, Switch, Textarea } from "@/components/ui";
import { NotificationCenter } from "@/components/NotificationCenter";

type Tab = "notifications" | "status" | "backup" | "users";

interface UserRow {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
}

export default function Settings() {
  const { user, t, toast, logout } = useApp();
  const [tab, setTab] = useState<Tab>("notifications");

  const [statusCfg, setStatusCfg] = useState({
    title: "Nebula-probe Status",
    description: "",
    logoUrl: "",
    customCss: "",
    monitorIds: [] as number[],
    agentIds: [] as number[],
  });
  const [allMonitors, setAllMonitors] = useState<Array<{ id: number; name: string }>>([]);
  const [allAgents, setAllAgents] = useState<Array<{ id: number; name: string }>>([]);

  const [backupPwd, setBackupPwd] = useState("");
  const [backupMode, setBackupMode] = useState<"full" | "compact">("full");
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  const [users, setUsers] = useState<UserRow[]>([]);
  const [allowReg, setAllowReg] = useState(false);
  const [newUser, setNewUser] = useState<{ username: string; email: string; password: string; role: UserRole }>({
    username: "",
    email: "",
    password: "",
    role: "user",
  });
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editUserForm, setEditUserForm] = useState<{ username: string; email: string; role: UserRole; password: string }>({
    username: "",
    email: "",
    role: "user",
    password: "",
  });
  const [deletingUser, setDeletingUser] = useState<UserRow | null>(null);
  const [pwdForm, setPwdForm] = useState({ currentPassword: "", newPassword: "" });

  const loadAll = useCallback(() => {
    apiFetch<{ config: typeof statusCfg }>("/api/status/config").then((r) => setStatusCfg(r.config)).catch(() => {});
    apiFetch<{ monitors: typeof allMonitors }>("/api/monitors").then((r) => setAllMonitors(r.monitors)).catch(() => {});
    apiFetch<{ agents: typeof allAgents }>("/api/agents").then((r) => setAllAgents(r.agents)).catch(() => {});
    if (user?.role === "admin") {
      apiFetch<{ users: UserRow[] }>("/api/users").then((r) => setUsers(r.users)).catch(() => {});
      apiFetch<{ settings: { allowNewUserRegistration: boolean } }>("/api/settings")
        .then((r) => setAllowReg(r.settings.allowNewUserRegistration))
        .catch(() => {});
    }
  }, [user?.role]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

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

  function openEditUser(u: UserRow) {
    setEditingUser(u);
    setEditUserForm({ username: u.username, email: u.email ?? "", role: u.role, password: "" });
  }

  async function saveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    try {
      const body: Record<string, unknown> = {
        username: editUserForm.username,
        email: editUserForm.email,
        role: editUserForm.role,
      };
      if (editUserForm.password.trim()) body.password = editUserForm.password.trim();
      await apiFetch(`/api/users/${editingUser.id}`, { method: "PUT", body: JSON.stringify(body) });
      toast(t("set.userUpdated"));
      setEditingUser(null);
      loadAll();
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

      {tab === "notifications" && <NotificationCenter />}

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
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-500">{t("set.logoUrl")}</label>
                <Input value={statusCfg.logoUrl} onChange={(e) => setStatusCfg({ ...statusCfg, logoUrl: e.target.value })} placeholder="https://example.com/logo.png" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-500">{t("set.customCss")}</label>
                <Textarea rows={2} value={statusCfg.customCss} onChange={(e) => setStatusCfg({ ...statusCfg, customCss: e.target.value })} placeholder=".status-hero { border-radius: 1rem; }" className="font-mono text-xs" />
              </div>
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
                <Switch
                  checked={allowReg}
                  onChange={async (next) => {
                    await apiFetch("/api/settings", { method: "PUT", body: JSON.stringify({ allowNewUserRegistration: next }) });
                    setAllowReg(next);
                    toast(t("set.regUpdated"));
                  }}
                  label={t("set.allowSignup")}
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} placeholder={t("auth.username")} />
                <Input type="email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} placeholder={t("auth.email")} />
                <Input type="password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} placeholder={t("auth.password")} />
                <div className="flex gap-2">
                  <Select
                    className="flex-1"
                    value={newUser.role}
                    onChange={(val) => setNewUser({ ...newUser, role: val as UserRole })}
                    options={USER_ROLES.map((r) => ({ value: r, label: r === "admin" ? t("role.admin") : t("role.user") }))}
                  />
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await apiFetch("/api/users", { method: "POST", body: JSON.stringify(newUser) });
                        setNewUser({ username: "", email: "", password: "", role: "user" });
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
              </div>
              <div className="space-y-1.5 text-sm">
                {users.map((u) => (
                  <div key={u.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-white/[0.08]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{u.username}</span>
                      <Badge tone={u.role === "admin" ? "sky" : "slate"}>
                        {u.role === "admin" ? t("role.admin") : t("role.user")}
                      </Badge>
                      {u.email && <span className="hidden truncate text-xs text-slate-400 sm:inline">{u.email}</span>}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" onClick={() => openEditUser(u)} title={t("common.edit")}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      {u.id !== user.id && (
                        <Button size="sm" variant="ghost" onClick={() => setDeletingUser(u)} title={t("common.delete")}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      <Modal open={Boolean(editingUser)} title={t("set.editUser")} onClose={() => setEditingUser(null)}>
        <form onSubmit={saveEditUser} className="space-y-3">
          <Input value={editUserForm.username} onChange={(e) => setEditUserForm({ ...editUserForm, username: e.target.value })} placeholder={t("auth.username")} required />
          <Input type="email" value={editUserForm.email} onChange={(e) => setEditUserForm({ ...editUserForm, email: e.target.value })} placeholder={t("auth.email")} />
          <Select
            className="w-full"
            value={editUserForm.role}
            onChange={(val) => setEditUserForm({ ...editUserForm, role: val as UserRole })}
            options={USER_ROLES.map((r) => ({ value: r, label: r === "admin" ? t("role.admin") : t("role.user") }))}
          />
          <Input type="password" value={editUserForm.password} onChange={(e) => setEditUserForm({ ...editUserForm, password: e.target.value })} placeholder={t("set.resetPwdHint")} />
          <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setEditingUser(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm">
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title={t("common.delete")}
        message={t("set.confirmDeleteUser")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setDeletingUser(null)}
        onConfirm={async () => {
          if (!deletingUser) return;
          await apiFetch(`/api/users/${deletingUser.id}`, { method: "DELETE" });
          toast(t("set.userDeleted"));
          setDeletingUser(null);
          loadAll();
        }}
      />
    </div>
  );
}
