import { useCallback, useEffect, useMemo, useState } from "react";
import { Flame, Radar, ShieldAlert, Sliders, Trash2, Users } from "lucide-react";
import { ATTACK_SEVERITIES, ATTACK_TYPES, type AttackSeverity, type AttackType } from "@shared/contracts";
import { ATTACK_COLORS } from "@shared/security";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, ConfirmDialog, Input, Select, type SelectOption } from "@/components/ui";
import { AttackGlobe3D, type HostNodePoint } from "@/components/AttackGlobe3D";
import { SecurityPolicyModal } from "@/components/SecurityPolicyModal";
import type { I18nKey } from "@/lib/i18n";

interface SecuritySummary {
  totals: { events: number; hits: number; criticalHigh: number; uniqueIps: number };
  byType: Array<{ attackType: AttackType; count: number; hits: number }>;
  topIps: Array<{ sourceIp: string; count: number; hits: number; topType: AttackType; lastSeen: string }>;
  portExposure: { total: number; publicOpen: number; highRisk: number };
}

interface SecurityEventRow {
  id: number;
  agentId: number;
  agentName: string;
  sourceIp: string;
  attackType: AttackType;
  severity: AttackSeverity;
  targetHost: string;
  path: string;
  method: string;
  statusCode: number;
  userAgent: string;
  ruleName: string;
  hitCount: number;
  sample: string;
  occurredAt: string;
}

interface AgentGeoRow {
  id: number;
  name: string;
  status: string;
  geo: { lat?: number; lon?: number } | null;
}

type SideView = "all" | "logs" | "stats";

export default function Security() {
  const { t, toast, liveRevision } = useApp();
  const [summary, setSummary] = useState<SecuritySummary | null>(null);
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [hosts, setHosts] = useState<HostNodePoint[]>([]);
  const [hours, setHours] = useState("24");
  const [agentFilter, setAgentFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [sevFilter, setSevFilter] = useState("");
  const [ipFilter, setIpFilter] = useState("");
  const [sideView, setSideView] = useState<SideView>("all");
  const [policyOpen, setPolicyOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);

  const load = useCallback(() => {
    const sumQs = new URLSearchParams({ hours });
    if (agentFilter) sumQs.set("agentId", agentFilter);

    const qs = new URLSearchParams({ hours });
    if (agentFilter) qs.set("agentId", agentFilter);
    if (typeFilter) qs.set("type", typeFilter);
    if (sevFilter) qs.set("severity", sevFilter);
    if (ipFilter.trim()) qs.set("ip", ipFilter.trim());

    apiFetch<SecuritySummary>(`/api/security/summary?${sumQs.toString()}`).then(setSummary).catch(() => {});
    apiFetch<{ events: SecurityEventRow[] }>(`/api/security/events?${qs.toString()}`)
      .then((res) => setEvents(res.events))
      .catch(() => {});
    apiFetch<{ agents: AgentGeoRow[] }>("/api/agents")
      .then((res) =>
        setHosts(
          res.agents.map((a, idx) => ({
            id: a.id,
            name: a.name,
            lat: a.geo?.lat ?? 31.23 + idx * 5,
            lon: a.geo?.lon ?? 121.47 + idx * 14,
            online: a.status === "active",
          }))
        )
      )
      .catch(() => {});
  }, [hours, agentFilter, typeFilter, sevFilter, ipFilter]);

  useEffect(() => {
    load();
  }, [load, liveRevision]);

  async function deleteEvent(id: number) {
    await apiFetch(`/api/security/events/${id}`, { method: "DELETE" });
    toast(t("sec.removed"));
    load();
  }

  const typeLabel = useCallback((type: AttackType) => t(`sec.type.${type}` as I18nKey), [t]);
  const sevLabel = useCallback((sev: AttackSeverity) => t(`sev.${sev}` as I18nKey), [t]);
  const sevTone = (sev: AttackSeverity) =>
    sev === "critical" || sev === "high" ? "rose" : sev === "medium" ? "amber" : "slate";

  const typeOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: t("sec.allTypes") },
      ...ATTACK_TYPES.map((type) => ({ value: type, label: typeLabel(type), dotColor: ATTACK_COLORS[type] })),
    ],
    [t, typeLabel]
  );

  const sevOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: t("sec.allLevels") },
      ...ATTACK_SEVERITIES.map((s) => ({
        value: s,
        label: sevLabel(s),
        dotColor: s === "critical" ? "#f43f5e" : s === "high" ? "#fb923c" : s === "medium" ? "#f59e0b" : "#94a3b8",
      })),
    ],
    [t, sevLabel]
  );

  const windowOptions = useMemo<SelectOption[]>(
    () => [
      { value: "1", label: t("sec.window1h") },
      { value: "24", label: t("sec.window24h") },
      { value: "168", label: t("sec.window7d") },
      { value: "720", label: t("sec.window30d") },
    ],
    [t]
  );

  const hostOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: t("sec.allHosts") },
      ...hosts.map((h) => ({ value: String(h.id), label: h.name, dotColor: h.online ? "#34d399" : "#f43f5e" })),
    ],
    [t, hosts]
  );

  async function clearEvents() {
    const qs = new URLSearchParams();
    if (agentFilter) qs.set("agentId", agentFilter);
    if (typeFilter) qs.set("type", typeFilter);
    await apiFetch(`/api/security/events?${qs.toString()}`, { method: "DELETE" });
    toast(t("sec.cleared"));
    setClearOpen(false);
    load();
  }

  const maxHits = Math.max(1, ...(summary?.byType.map((b) => b.hits) ?? [1]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t("sec.title")}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t("sec.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-500">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{t("sec.totalHits")}</span>
            <strong className="font-mono text-sm">{summary?.totals.hits ?? 0}</strong>
          </div>
          <div className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 font-medium text-amber-500">
            <Flame className="h-3.5 w-3.5" />
            <span>{t("sec.highCritical")}</span>
            <strong className="font-mono text-sm">{summary?.totals.criticalHigh ?? 0}</strong>
          </div>
          <div className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-1.5 font-medium text-sky-500">
            <Users className="h-3.5 w-3.5" />
            <span>{t("sec.uniqueIps")}</span>
            <strong className="font-mono text-sm">{summary?.totals.uniqueIps ?? 0}</strong>
          </div>
          <div className="tabular-nums inline-flex items-center gap-1.5 rounded-xl border border-violet-500/25 bg-violet-500/10 px-3 py-1.5 font-medium text-violet-500">
            <Radar className="h-3.5 w-3.5" />
            <span>{t("sec.highRiskPorts")}</span>
            <strong className="font-mono text-sm">{summary?.portExposure.highRisk ?? 0}</strong>
          </div>
          <Select size="sm" value={hours} onChange={setHours} options={windowOptions} className="w-28" />
          <Select size="sm" value={agentFilter} onChange={setAgentFilter} options={hostOptions} className="w-36" />
          <Button size="sm" variant="secondary" onClick={() => setPolicyOpen(true)}>
            <Sliders className="h-3.5 w-3.5" /> {t("sec.policyBtn")}
          </Button>
          {events.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setClearOpen(true)} className="text-rose-500 hover:bg-rose-500/10">
              <Trash2 className="h-3.5 w-3.5" /> {t("sec.clearEvents")}
            </Button>
          )}
        </div>
      </div>

      {/* Left 3/4 3D Cyber Threat Map + Right 1/4 Scrollable Sidebar */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-9">
          <AttackGlobe3D
            events={events}
            hosts={hosts}
            activeType={typeFilter}
            onSelectType={setTypeFilter}
            typeLabel={typeLabel}
          />
        </div>

        <aside className="flex min-w-0 flex-col gap-3 lg:col-span-3 lg:h-[calc(100vh-11.5rem)] lg:min-h-[560px]">
          {/* Segmented Control */}
          <div className="grid grid-cols-3 rounded-xl border border-slate-200/80 bg-white/80 p-1 text-xs font-medium dark:border-white/[0.08] dark:bg-slate-900/80">
            {(
              [
                ["all", t("sec.tabAll")],
                ["stats", t("sec.tabStats")],
                ["logs", t("sec.tabLogs")],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSideView(key)}
                className={`rounded-lg py-1.5 transition ${
                  sideView === key
                    ? "bg-sky-500 text-white shadow-sm"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="scroll-fade-y flex min-h-0 flex-1 flex-col gap-3 py-1 lg:overflow-y-auto lg:pr-1">
            {(sideView === "all" || sideView === "stats") && (
              <>
                <Card className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">{t("sec.attackTypes")}</h2>
                    {typeFilter && (
                      <button
                        type="button"
                        onClick={() => setTypeFilter("")}
                        className="text-[11px] font-medium text-sky-500 hover:underline"
                      >
                        {t("common.reset")}
                      </button>
                    )}
                  </div>
                  {!summary?.byType.length ? (
                    <div className="py-4 text-center text-xs text-slate-400">{t("common.empty")}</div>
                  ) : (
                    <div className="space-y-2">
                      {summary.byType.map((row) => {
                        const active = typeFilter === row.attackType;
                        return (
                          <button
                            key={row.attackType}
                            type="button"
                            onClick={() => setTypeFilter(active ? "" : row.attackType)}
                            className={`block w-full rounded-xl p-1.5 text-left transition ${
                              active ? "bg-sky-500/15 ring-1 ring-sky-500/45" : "hover:bg-slate-100/80 dark:hover:bg-white/[0.04]"
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1.5 font-medium">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: ATTACK_COLORS[row.attackType] }}
                                />
                                {typeLabel(row.attackType)}
                              </span>
                              <span className="tabular-nums font-mono text-[11px] text-slate-500">{row.hits}</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${Math.max(6, (row.hits / maxHits) * 100)}%`,
                                  backgroundColor: ATTACK_COLORS[row.attackType],
                                }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Card>

                <Card className="p-4">
                  <h2 className="mb-2.5 text-sm font-semibold">{t("sec.topAttackers")}</h2>
                  {!summary?.topIps.length ? (
                    <div className="py-4 text-center text-xs text-slate-400">{t("common.empty")}</div>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {summary.topIps.slice(0, 6).map((ip) => (
                        <button
                          key={ip.sourceIp}
                          type="button"
                          onClick={() => setIpFilter(ipFilter === ip.sourceIp ? "" : ip.sourceIp)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition ${
                            ipFilter === ip.sourceIp
                              ? "bg-rose-500/15 ring-1 ring-rose-500/45"
                              : "bg-slate-100/80 hover:bg-sky-500/10 dark:bg-white/[0.04]"
                          }`}
                        >
                          <span className="tabular-nums truncate font-mono font-semibold text-rose-500">{ip.sourceIp}</span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Badge tone="amber">{typeLabel(ip.topType)}</Badge>
                            <span className="tabular-nums font-mono text-[11px] text-slate-500">{ip.hits}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </Card>
              </>
            )}

            {(sideView === "all" || sideView === "logs") && (
              <Card className="flex-1 p-4">
                <div className="mb-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">{t("sec.events")}</h2>
                    <Badge tone="slate">{events.length}</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Select size="sm" value={typeFilter} onChange={setTypeFilter} options={typeOptions} />
                    <Select size="sm" value={sevFilter} onChange={setSevFilter} options={sevOptions} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={ipFilter}
                      onChange={(e) => setIpFilter(e.target.value)}
                      placeholder={t("sec.filterIp")}
                      className="py-1.5 text-xs"
                    />
                    {(typeFilter || sevFilter || ipFilter) && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setTypeFilter("");
                          setSevFilter("");
                          setIpFilter("");
                        }}
                      >
                        {t("common.reset")}
                      </Button>
                    )}
                  </div>
                </div>

                {!events.length ? (
                  <div className="py-6 text-center text-xs text-slate-400">{t("common.empty")}</div>
                ) : (
                  <div className="space-y-2">
                    {events.map((ev) => (
                      <div
                        key={ev.id}
                        style={{ borderLeftColor: ATTACK_COLORS[ev.attackType] }}
                        className="rounded-xl border border-slate-200/80 border-l-[3px] bg-slate-50/90 p-2.5 text-xs transition hover:border-slate-300 dark:border-white/[0.08] dark:bg-slate-950/70 dark:hover:border-white/15"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="tabular-nums truncate font-mono font-semibold text-rose-500">{ev.sourceIp}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Badge tone={sevTone(ev.severity)}>{sevLabel(ev.severity)}</Badge>
                            <button
                              type="button"
                              onClick={() => deleteEvent(ev.id)}
                              className="rounded p-0.5 text-slate-400 hover:text-rose-500"
                              title={t("common.delete")}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <Badge tone="violet">{typeLabel(ev.attackType)}</Badge>
                          <span className="truncate text-[11px] text-slate-500">→ {ev.agentName}</span>
                          <span className="tabular-nums ml-auto font-mono text-[11px] font-semibold">×{ev.hitCount}</span>
                        </div>
                        <div
                          className="mt-1.5 truncate rounded-lg bg-slate-200/70 px-2 py-1 font-mono text-[11px] text-slate-700 dark:bg-white/[0.05] dark:text-slate-300"
                          title={ev.sample || `${ev.method} ${ev.path}`}
                        >
                          {ev.method} {ev.path}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span className="truncate">{ev.ruleName}</span>
                          <span className="tabular-nums shrink-0 font-mono">{new Date(ev.occurredAt).toLocaleTimeString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </div>
        </aside>
      </div>

      <SecurityPolicyModal open={policyOpen} onClose={() => setPolicyOpen(false)} onUpdated={load} />
      <ConfirmDialog
        open={clearOpen}
        title={t("sec.confirmClearTitle")}
        message={t("sec.confirmClearMsg")}
        confirmLabel={t("sec.clearEvents")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setClearOpen(false)}
        onConfirm={clearEvents}
      />
    </div>
  );
}
