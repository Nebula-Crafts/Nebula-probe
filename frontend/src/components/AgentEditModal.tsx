import React, { useEffect, useMemo, useState } from "react";
import { CalendarPlus } from "lucide-react";
import {
  CURRENCIES,
  TRAFFIC_MODES,
  type AgentGeo,
  type Renewal,
  type TrafficPlan,
} from "@shared/contracts";
import { COUNTRY_CATALOG } from "@shared/geo";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Button, Input, Modal, Select, Switch } from "@/components/ui";
import { CountryFlag } from "@/components/CountryFlag";
import type { I18nKey } from "@/lib/i18n";

export interface EditableAgent {
  id: number;
  name: string;
  groupName?: string | null;
  remark?: string;
  publicIp?: string;
  geo?: Partial<AgentGeo> | null;
  renewal?: Renewal | null;
  trafficPlan?: TrafficPlan | null;
}

export function AgentEditModal({
  agent,
  onClose,
  onSaved,
}: {
  agent: EditableAgent | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang, toast } = useApp();
  const [name, setName] = useState("");
  const [groupName, setGroupName] = useState("");
  const [remark, setRemark] = useState("");
  const [publicIp, setPublicIp] = useState("");
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");

  const [provider, setProvider] = useState("");
  const [due, setDue] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>("CNY");
  const [months, setMonths] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);

  const [quotaGb, setQuotaGb] = useState("");
  const [resetDay, setResetDay] = useState("1");
  const [trafficMode, setTrafficMode] = useState<(typeof TRAFFIC_MODES)[number]>("sum");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!agent) return;
    setName(agent.name);
    setGroupName(agent.groupName ?? "");
    setRemark(agent.remark ?? "");
    setPublicIp(agent.publicIp ?? "");
    setCountry(agent.geo?.country ?? "");
    setCity(agent.geo?.city ?? "");
    setLat(agent.geo?.lat !== undefined ? String(agent.geo.lat) : "");
    setLon(agent.geo?.lon !== undefined ? String(agent.geo.lon) : "");

    setProvider(agent.renewal?.provider ?? "");
    setDue(agent.renewal?.due ?? "");
    setAmount(agent.renewal?.amount !== null && agent.renewal?.amount !== undefined ? String(agent.renewal.amount) : "");
    setCurrency(agent.renewal?.currency ?? "CNY");
    setMonths(agent.renewal?.months !== null && agent.renewal?.months !== undefined ? String(agent.renewal.months) : "");
    setAutoRenew(Boolean(agent.renewal?.auto));

    const bytes = agent.trafficPlan?.quotaBytes;
    setQuotaGb(bytes ? String(Math.round((bytes / (1024 * 1024 * 1024)) * 100) / 100) : "");
    setResetDay(String(agent.trafficPlan?.resetDay ?? 1));
    setTrafficMode(agent.trafficPlan?.mode ?? "sum");
  }, [agent]);

  const countryOptions = useMemo(
    () => [
      { value: "", label: lang === "zh" ? "自动识别" : "Auto Detect" },
      ...Object.values(COUNTRY_CATALOG).map((c) => ({
        value: c.code,
        label: `${lang === "zh" ? c.zh : c.en} (${c.code})`,
      })),
    ],
    [lang]
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!agent) return;
    setSaving(true);
    try {
      const geo: AgentGeo | null =
        country || city || lat || lon
          ? {
              country: country.trim().toUpperCase(),
              region: agent.geo?.region ?? "",
              city: city.trim(),
              lat: lat.trim() !== "" && Number.isFinite(Number(lat)) ? Number(lat) : undefined,
              lon: lon.trim() !== "" && Number.isFinite(Number(lon)) ? Number(lon) : undefined,
            }
          : null;

      const renewal: Renewal | null =
        due || provider || amount || months
          ? {
              due: /^\d{4}-\d{2}-\d{2}$/.test(due.trim()) ? due.trim() : null,
              provider: provider.trim(),
              amount: amount.trim() !== "" && Number.isFinite(Number(amount)) ? Number(amount) : null,
              currency,
              months: months.trim() !== "" && Number.isInteger(Number(months)) ? Number(months) : null,
              auto: autoRenew,
            }
          : null;

      const parsedGb = Number(quotaGb);
      const trafficPlan: TrafficPlan | null =
        quotaGb.trim() !== "" && Number.isFinite(parsedGb) && parsedGb > 0
          ? {
              quotaBytes: Math.round(parsedGb * 1024 * 1024 * 1024),
              resetDay: Math.max(1, Math.min(28, Number(resetDay) || 1)),
              mode: trafficMode,
              interfaces: agent.trafficPlan?.interfaces ?? [],
            }
          : null;

      await apiFetch(`/api/agents/${agent.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: name.trim(),
          groupName: groupName.trim() || null,
          remark: remark.trim(),
          publicIp: publicIp.trim(),
          geo,
          renewal,
          trafficPlan,
        }),
      });
      toast(t("agent.updated"));
      onSaved();
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setSaving(false);
    }
  }

  async function extendRenewal() {
    if (!agent) return;
    try {
      const res = await apiFetch<{ due: string }>(`/api/agents/${agent.id}/renewal/extend`, { method: "PUT" });
      setDue(res.due);
      toast(`${t("agent.renewalExtended")}: ${res.due}`);
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Extend failed", "error");
    }
  }

  return (
    <Modal open={Boolean(agent)} title={t("agent.editTitle")} subtitle={t("agent.editSub")} onClose={onClose}>
      <form onSubmit={save} className="space-y-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-slate-500">{t("agent.name")}</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-500">{t("agent.groupName")}</label>
            <Input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="生产 / 亚太 / 欧洲" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-500">{t("agent.publicIp")}</label>
            <Input value={publicIp} onChange={(e) => setPublicIp(e.target.value)} placeholder="203.0.113.10" className="font-mono" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-500">{t("agent.remark")}</label>
            <Input value={remark} onChange={(e) => setRemark(e.target.value)} />
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-white/[0.08] dark:bg-slate-950/50">
          <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <CountryFlag code={country} lang={lang} />
            <span>{t("agent.geoCountry")}</span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Select className="w-full" value={country} onChange={setCountry} options={countryOptions} />
            <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder={t("agent.geoCity")} />
            <Input value={lat} onChange={(e) => setLat(e.target.value)} placeholder={`${t("agent.geoLat")} (e.g. 31.23)`} className="font-mono" />
            <Input value={lon} onChange={(e) => setLon(e.target.value)} placeholder={`${t("agent.geoLon")} (e.g. 121.47)`} className="font-mono" />
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-white/[0.08] dark:bg-slate-950/50">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-700 dark:text-slate-200">{t("agent.renewalSection")}</span>
            {agent?.renewal?.due && agent?.renewal?.months && (
              <Button type="button" size="sm" variant="secondary" onClick={extendRenewal}>
                <CalendarPlus className="h-3.5 w-3.5" /> {t("agent.renewalExtend")}
              </Button>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Input value={provider} onChange={(e) => setProvider(e.target.value)} placeholder={t("agent.renewalProvider")} />
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            <Input type="number" min={1} max={120} value={months} onChange={(e) => setMonths(e.target.value)} placeholder={t("agent.renewalMonths")} />
            <Input type="number" step="0.01" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t("agent.renewalAmount")} />
            <Select
              className="w-full"
              value={currency}
              onChange={(v) => setCurrency(v as (typeof CURRENCIES)[number])}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
            <div className="flex items-center">
              <Switch checked={autoRenew} onChange={setAutoRenew} label={t("agent.renewalAuto")} />
            </div>
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-white/[0.08] dark:bg-slate-950/50">
          <span className="block font-semibold text-slate-700 dark:text-slate-200">{t("agent.trafficSection")}</span>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Input type="number" min={0} step="1" value={quotaGb} onChange={(e) => setQuotaGb(e.target.value)} placeholder={t("agent.trafficQuotaGb")} />
            <Input type="number" min={1} max={28} value={resetDay} onChange={(e) => setResetDay(e.target.value)} placeholder={t("agent.trafficResetDay")} />
            <Select
              className="w-full"
              value={trafficMode}
              onChange={(v) => setTrafficMode(v as (typeof TRAFFIC_MODES)[number])}
              options={TRAFFIC_MODES.map((m) => ({ value: m, label: t(`agent.trafficMode.${m}` as I18nKey) }))}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.08]">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
