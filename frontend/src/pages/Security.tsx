import { useCallback, useEffect, useState } from "react";
import { Flame, Radar, ShieldAlert, Trash2, Users } from "lucide-react";
import { ATTACK_SEVERITIES, ATTACK_TYPES, type AttackSeverity, type AttackType } from "@shared/contracts";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Card, Input, Select, StatCard } from "@/components/ui";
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

export default function Security() {
  const { t, toast, liveRevision } = useApp();
  const [summary, setSummary] = useState<SecuritySummary | null>(null);
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [typeFilter, setTypeFilter] = useState("");
  const [sevFilter, setSevFilter] = useState("");
  const [ipFilter, setIpFilter] = useState("");

  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (typeFilter) qs.set("type", typeFilter);
    if (sevFilter) qs.set("severity", sevFilter);
    if (ipFilter.trim()) qs.set("ip", ipFilter.trim());

    apiFetch<SecuritySummary>("/api/security/summary?hours=24").then(setSummary).catch(() => {});
    apiFetch<{ events: SecurityEventRow[] }>(`/api/security/events?${qs.toString()}`)
      .then((res) => setEvents(res.events))
      .catch(() => {});
  }, [typeFilter, sevFilter, ipFilter]);

  useEffect(() => {
    load();
  }, [load, liveRevision]);

  async function deleteEvent(id: number) {
    await apiFetch(`/api/security/events/${id}`, { method: "DELETE" });
    toast("Security event removed");
    load();
  }

  const typeLabel = (type: AttackType) => t(`sec.type.${type}` as I18nKey);
  const sevTone = (sev: AttackSeverity) =>
    sev === "critical" || sev === "high" ? "rose" : sev === "medium" ? "amber" : "slate";

  const maxHits = Math.max(1, ...(summary?.byType.map((b) => b.hits) ?? [1]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("sec.title")}</h1>
        <p className="text-xs text-slate-500">{t("sec.subtitle")}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("sec.totalHits")} value={summary?.totals.hits ?? 0} sub={`${summary?.totals.events ?? 0} alerts`} icon={<ShieldAlert className="h-5 w-5" />} tone="rose" />
        <StatCard label={t("sec.highCritical")} value={summary?.totals.criticalHigh ?? 0} sub="SQLi / XSS / CC / Traversal" icon={<Flame className="h-5 w-5" />} tone="amber" />
        <StatCard label={t("sec.uniqueIps")} value={summary?.totals.uniqueIps ?? 0} sub="Distinct attacker IPs" icon={<Users className="h-5 w-5" />} tone="sky" />
        <StatCard label={t("sec.highRiskPorts")} value={summary?.portExposure.highRisk ?? 0} sub={`${summary?.portExposure.publicOpen ?? 0} public open`} icon={<Radar className="h-5 w-5" />} tone="amber" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-semibold">{t("sec.attackTypes")}</h2>
          {!summary?.byType.length ? (
            <div className="py-8 text-center text-xs text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="space-y-3">
              {summary.byType.map((row) => (
                <div key={row.attackType}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium">{typeLabel(row.attackType)}</span>
                    <span className="font-mono text-slate-500">{row.hits} hits ({row.count})</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500"
                      style={{ width: `${Math.max(4, (row.hits / maxHits) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 font-semibold">{t("sec.topAttackers")}</h2>
          {!summary?.topIps.length ? (
            <div className="py-8 text-center text-xs text-slate-400">{t("common.empty")}</div>
          ) : (
            <div className="space-y-2 text-xs">
              {summary.topIps.map((ip) => (
                <div
                  key={ip.sourceIp}
                  onClick={() => setIpFilter(ip.sourceIp)}
                  className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-100 px-3 py-2 transition hover:bg-sky-500/10 dark:bg-slate-800/60"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-rose-500">{ip.sourceIp}</span>
                    <Badge tone="amber">{typeLabel(ip.topType)}</Badge>
                  </div>
                  <span className="font-mono text-slate-500">{ip.hits} hits</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t("sec.events")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">All Attack Types</option>
              {ATTACK_TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
            </Select>
            <Select value={sevFilter} onChange={(e) => setSevFilter(e.target.value)}>
              <option value="">All Severities</option>
              {ATTACK_SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
            <Input
              value={ipFilter}
              onChange={(e) => setIpFilter(e.target.value)}
              placeholder="Filter source IP..."
              className="w-40"
            />
            {(typeFilter || sevFilter || ipFilter) && (
              <Button size="sm" variant="secondary" onClick={() => { setTypeFilter(""); setSevFilter(""); setIpFilter(""); }}>
                Reset
              </Button>
            )}
          </div>
        </div>

        {!events.length ? (
          <div className="py-10 text-center text-sm text-slate-400">{t("common.empty")}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Host</th>
                  <th className="py-2 pr-3">Source IP</th>
                  <th className="py-2 pr-3">Attack Type</th>
                  <th className="py-2 pr-3">Severity</th>
                  <th className="py-2 pr-3">Request / Payload</th>
                  <th className="py-2 pr-3">Hits</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 pr-3 font-mono text-slate-500">{new Date(ev.occurredAt).toLocaleTimeString()}</td>
                    <td className="py-2.5 pr-3 font-medium">{ev.agentName}</td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-rose-500">{ev.sourceIp}</td>
                    <td className="py-2.5 pr-3"><Badge tone="violet">{typeLabel(ev.attackType)}</Badge></td>
                    <td className="py-2.5 pr-3"><Badge tone={sevTone(ev.severity)}>{ev.severity}</Badge></td>
                    <td className="max-w-xs truncate py-2.5 pr-3 font-mono text-slate-500" title={ev.sample || ev.path}>
                      {ev.method} {ev.path}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{ev.hitCount}</td>
                    <td className="py-2.5">
                      <button onClick={() => deleteEvent(ev.id)} className="text-slate-400 hover:text-rose-500">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
