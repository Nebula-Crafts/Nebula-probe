import React, { useCallback, useEffect, useState } from "react";
import { Bell, ChevronDown, ChevronUp, Pause, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { HTTP_METHODS, type HttpMethod } from "@shared/contracts";
import { formatMs } from "@shared/format";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, ConfirmDialog, Input, Modal, Select, Switch, Textarea } from "@/components/ui";
import { SparklineChart } from "@/components/Charts";
import { AlertOverrideModal } from "@/components/AlertOverrideModal";

interface MonitorItem {
  id: number;
  name: string;
  url: string;
  method: HttpMethod;
  intervalSec: number;
  timeoutSec: number;
  expectedStatus: number;
  headers: Record<string, string>;
  body: string;
  remark: string;
  active: boolean;
  status: string;
  responseMs: number;
  lastChecked: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
}

interface MonitorDetail {
  monitor: MonitorItem;
  history: Array<{ id: number; status: string; responseMs: number; statusCode: number | null; error: string | null; checkedAt: string }>;
  daily: Array<{ date: string; availability: number; avgMs: number; totalChecks: number }>;
}

interface HeaderRow {
  key: string;
  value: string;
}

const EMPTY_FORM = {
  name: "",
  url: "https://",
  method: "GET" as HttpMethod,
  intervalSec: 5,
  timeoutSec: 10,
  expectedStatus: 200,
  body: "",
  remark: "",
  active: true,
};

export default function Monitors() {
  const { t, toast, liveRevision } = useApp();
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [selected, setSelected] = useState<MonitorDetail | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>([]);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [alertTarget, setAlertTarget] = useState<MonitorItem | null>(null);
  const [deleting, setDeleting] = useState<MonitorItem | null>(null);

  const loadList = useCallback(() => {
    apiFetch<{ monitors: MonitorItem[] }>("/api/monitors")
      .then((res) => setMonitors(res.monitors))
      .catch(() => {});
  }, []);

  const loadDetail = useCallback((id: number) => {
    apiFetch<MonitorDetail>(`/api/monitors/${id}`)
      .then(setSelected)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList, liveRevision]);

  useEffect(() => {
    if (selected) loadDetail(selected.monitor.id);
  }, [liveRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setHeaderRows([]);
    setModalOpen(true);
  }

  function openEdit(item: MonitorItem) {
    setEditingId(item.id);
    setForm({
      name: item.name,
      url: item.url,
      method: item.method,
      intervalSec: item.intervalSec,
      timeoutSec: item.timeoutSec,
      expectedStatus: item.expectedStatus,
      body: item.body ?? "",
      remark: item.remark ?? "",
      active: item.active,
    });
    setHeaderRows(Object.entries(item.headers ?? {}).map(([key, value]) => ({ key, value })));
    setModalOpen(true);
  }

  async function saveMonitor(e: React.FormEvent) {
    e.preventDefault();
    const headers: Record<string, string> = {};
    for (const row of headerRows) {
      if (row.key.trim()) headers[row.key.trim()] = row.value;
    }
    const payload = { ...form, headers };
    try {
      if (editingId) {
        await apiFetch(`/api/monitors/${editingId}`, { method: "PUT", body: JSON.stringify(payload) });
        toast(t("mon.updated"));
      } else {
        const res = await apiFetch<{ monitor: MonitorItem }>("/api/monitors", { method: "POST", body: JSON.stringify(payload) });
        toast(t("mon.created"));
        if (res.monitor?.id && payload.active) {
          await apiFetch(`/api/monitors/${res.monitor.id}/check`, { method: "POST" }).catch(() => {});
          loadDetail(res.monitor.id);
        }
      }
      setModalOpen(false);
      loadList();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    }
  }

  async function toggleActive(item: MonitorItem) {
    try {
      await apiFetch(`/api/monitors/${item.id}`, {
        method: "PUT",
        body: JSON.stringify({ active: !item.active }),
      });
      toast(t("mon.updated"));
      loadList();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function moveMonitor(id: number, delta: -1 | 1) {
    const idx = monitors.findIndex((m) => m.id === id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= monitors.length) return;
    const next = [...monitors];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setMonitors(next);
    await apiFetch("/api/monitors/order", {
      method: "PUT",
      body: JSON.stringify({ ids: next.map((m) => m.id) }),
    }).catch(loadList);
  }

  async function checkNow(id: number) {
    setCheckingId(id);
    try {
      const res = await apiFetch<{ result: { status: string; responseMs: number } }>(`/api/monitors/${id}/check`, { method: "POST" });
      toast(`Probe ${res.result.status.toUpperCase()} (${formatMs(res.result.responseMs)})`);
      loadList();
      loadDetail(id);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Check failed", "error");
    } finally {
      setCheckingId(null);
    }
  }

  const showBodyField = form.method !== "GET" && form.method !== "HEAD";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("mon.title")}</h1>
          <p className="text-xs text-slate-500">{t("mon.subtitle")}</p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> {t("mon.add")}
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {!monitors.length ? (
            <Card className="py-12 text-center text-sm text-slate-400">{t("common.empty")}</Card>
          ) : (
            monitors.map((m, idx) => (
              <Card
                key={m.id}
                className={`cursor-pointer transition ${selected?.monitor.id === m.id ? "ring-2 ring-sky-500" : ""} ${!m.active ? "opacity-70" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3" onClick={() => loadDetail(m.id)}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{m.name}</span>
                      {!m.active ? (
                        <Badge tone="slate">{t("mon.paused")}</Badge>
                      ) : (
                        <Badge tone={m.status === "up" ? "emerald" : m.status === "down" ? "rose" : "amber"}>
                          {m.status === "up" ? t("status.up") : m.status === "down" ? t("status.down") : t("status.pending")}
                        </Badge>
                      )}
                      <Badge tone="slate">{m.method}</Badge>
                      <span className="tabular-nums text-xs text-slate-500">{m.intervalSec}s</span>
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-500">{m.url}</div>
                    {m.remark && <div className="mt-0.5 truncate text-[11px] text-slate-400">{m.remark}</div>}
                    {m.lastError && <div className="mt-1 text-xs text-rose-500">{m.lastError}</div>}
                  </div>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <span className="tabular-nums mr-1 font-mono text-sm font-semibold">{formatMs(m.responseMs)}</span>
                    <Button size="sm" variant="secondary" disabled={checkingId === m.id} onClick={() => checkNow(m.id)}>
                      <Play className="h-3.5 w-3.5" /> {t("mon.checkNow")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => toggleActive(m)} title={m.active ? t("mon.paused") : t("mon.active")}>
                      {m.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 text-emerald-500" />}
                    </Button>
                    {idx > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => void moveMonitor(m.id, -1)} title="上移">
                        <ChevronUp className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {idx < monitors.length - 1 && (
                      <Button size="sm" variant="ghost" onClick={() => void moveMonitor(m.id, 1)} title="下移">
                        <ChevronDown className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setAlertTarget(m)} title={t("mon.alertRule")}>
                      <Bell className="h-3.5 w-3.5 text-amber-500" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(m)} title={t("common.edit")}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(m)} title={t("common.delete")}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>

        <Card>
          <h2 className="mb-3 font-semibold">{selected ? selected.monitor.name : t("mon.history")}</h2>
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-400">{t("mon.selectHint")}</div>
          ) : (
            <div className="space-y-4">
              <div className="h-24 overflow-hidden">
                <SparklineChart
                  values={selected.history.map((h) => h.responseMs)}
                  max={Math.max(10, ...selected.history.map((h) => h.responseMs))}
                  color="#10b981"
                  height={90}
                  unit=" ms"
                />
              </div>

              {selected.daily.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{t("mon.daily30d")}</span>
                    <span className="tabular-nums font-mono font-semibold text-emerald-500">
                      {(selected.daily.reduce((s, d) => s + d.availability, 0) / selected.daily.length).toFixed(2)}%
                    </span>
                  </div>
                  <div className="flex gap-1">
                    {selected.daily.map((d) => (
                      <div
                        key={d.date}
                        title={`${d.date} · ${d.availability.toFixed(2)}% · ${formatMs(d.avgMs)} (${d.totalChecks})`}
                        className={`h-5 flex-1 rounded-sm ${
                          d.availability >= 99 ? "bg-emerald-500" : d.availability >= 90 ? "bg-amber-500" : "bg-rose-500"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="flex gap-1">
                {selected.history.slice(-30).map((h) => (
                  <div
                    key={h.id}
                    title={`${h.checkedAt} · ${h.status} · ${formatMs(h.responseMs)}`}
                    className={`h-5 flex-1 rounded-sm ${h.status === "up" ? "bg-emerald-500" : "bg-rose-500"}`}
                  />
                ))}
              </div>
              <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
                {[...selected.history].reverse().slice(0, 20).map((h) => (
                  <div key={h.id} className="flex items-center justify-between rounded-lg bg-slate-100 px-2.5 py-1.5 dark:bg-slate-800/60">
                    <span className="tabular-nums font-mono text-slate-500">{new Date(h.checkedAt).toLocaleTimeString()}</span>
                    <Badge tone={h.status === "up" ? "emerald" : "rose"}>{h.statusCode ?? h.status}</Badge>
                    <span className="tabular-nums font-mono">{formatMs(h.responseMs)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      <Modal open={modalOpen} title={editingId ? t("mon.editTitle") : t("mon.add")} subtitle={t("mon.modalSub")} onClose={() => setModalOpen(false)}>
        <form onSubmit={saveMonitor} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.name")}</label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder={t("mon.namePlaceholder")} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.remark")}</label>
              <Input value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} placeholder={t("mon.remark")} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.url")}</label>
            <Input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} required placeholder="https://example.com/health" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.method")}</label>
              <Select
                className="w-full"
                value={form.method}
                onChange={(val) => setForm({ ...form, method: val as HttpMethod })}
                options={HTTP_METHODS.map((m) => ({ value: m, label: m }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.expected")}</label>
              <Input type="number" value={form.expectedStatus} onChange={(e) => setForm({ ...form, expectedStatus: Number(e.target.value) })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.interval")}</label>
              <Input type="number" min={1} max={86400} value={form.intervalSec} onChange={(e) => setForm({ ...form, intervalSec: Number(e.target.value) })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.timeout")}</label>
              <Input type="number" min={1} max={120} value={form.timeoutSec} onChange={(e) => setForm({ ...form, timeoutSec: Number(e.target.value) })} />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/[0.08] dark:bg-slate-950/50">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-600 dark:text-slate-300">{t("mon.headers")}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => setHeaderRows((r) => [...r, { key: "", value: "" }])}>
                <Plus className="h-3 w-3" /> {t("mon.addHeader")}
              </Button>
            </div>
            {headerRows.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  value={row.key}
                  onChange={(e) => setHeaderRows((prev) => prev.map((it, i) => (i === idx ? { ...it, key: e.target.value } : it)))}
                  placeholder={t("mon.headerKey")}
                  className="py-1.5 font-mono text-xs"
                />
                <Input
                  value={row.value}
                  onChange={(e) => setHeaderRows((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)))}
                  placeholder={t("mon.headerVal")}
                  className="py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setHeaderRows((prev) => prev.filter((_, i) => i !== idx))}
                  className="rounded p-1 text-slate-400 hover:text-rose-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {showBodyField && (
            <div>
              <label className="mb-1 block font-medium text-slate-500 dark:text-slate-400">{t("mon.body")}</label>
              <Textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder='{"ping": true}' className="font-mono text-xs" />
            </div>
          )}

          <Switch checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label={t("mon.active")} />

          <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit">{t("common.save")}</Button>
          </div>
        </form>
      </Modal>

      <AlertOverrideModal
        open={Boolean(alertTarget)}
        scope="monitor"
        targetId={alertTarget?.id ?? null}
        targetName={alertTarget?.name ?? ""}
        onClose={() => setAlertTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t("mon.confirmDeleteTitle")}
        message={t("mon.confirmDeleteMsg")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await apiFetch(`/api/monitors/${deleting.id}`, { method: "DELETE" });
            toast(t("mon.deleted"));
            if (selected?.monitor.id === deleting.id) setSelected(null);
            setDeleting(null);
            loadList();
          } catch (err) {
            toast(err instanceof Error ? err.message : "Delete failed", "error");
          }
        }}
      />
    </div>
  );
}
