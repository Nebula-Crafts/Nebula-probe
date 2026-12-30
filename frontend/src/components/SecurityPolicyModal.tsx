import React, { useCallback, useEffect, useState } from "react";
import { Plus, Shield, Trash2 } from "lucide-react";
import { ATTACK_SEVERITIES, type AttackSeverity, type SecurityPolicy } from "@shared/contracts";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Badge, Button, Input, Modal, Select, Switch, Textarea } from "@/components/ui";
import type { I18nKey } from "@/lib/i18n";

interface SecurityRuleRow {
  id: number;
  ruleKey: string;
  name: string;
  attackType: "sqli" | "xss" | "path_traversal" | "sensitive_scan" | "malicious_bot";
  severity: AttackSeverity;
  target: "path" | "ua";
  pattern: string;
  enabled: boolean;
  isBuiltin: boolean;
}

const RULE_ATTACK_TYPES = ["sqli", "xss", "path_traversal", "sensitive_scan", "malicious_bot"] as const;

export function SecurityPolicyModal({
  open,
  onClose,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { user, t, toast } = useApp();
  const isAdmin = user?.role === "admin";
  const [policy, setPolicy] = useState<SecurityPolicy>({ ccWindowSec: 10, ccThreshold: 60, ipWhitelist: [] });
  const [whitelistText, setWhitelistText] = useState("");
  const [rules, setRules] = useState<SecurityRuleRow[]>([]);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [newRule, setNewRule] = useState<{
    name: string;
    attackType: SecurityRuleRow["attackType"];
    severity: AttackSeverity;
    target: "path" | "ua";
    pattern: string;
  }>({
    name: "",
    attackType: "sensitive_scan",
    severity: "high",
    target: "path",
    pattern: "",
  });

  const load = useCallback(() => {
    apiFetch<{ policy: SecurityPolicy; rules: SecurityRuleRow[] }>("/api/security/policy")
      .then((res) => {
        setPolicy(res.policy);
        setWhitelistText(res.policy.ipWhitelist.join("\n"));
        setRules(res.rules);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  async function savePolicy(e: React.FormEvent) {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const ipWhitelist = whitelistText
        .split(/[\n,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch("/api/security/policy", {
        method: "PUT",
        body: JSON.stringify({
          ccWindowSec: policy.ccWindowSec,
          ccThreshold: policy.ccThreshold,
          ipWhitelist,
        }),
      });
      toast(t("sec.policySaved"));
      onUpdated();
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    } finally {
      setSavingPolicy(false);
    }
  }

  async function toggleRule(rule: SecurityRuleRow, enabled: boolean) {
    try {
      await apiFetch(`/api/security/rules/${rule.id}`, {
        method: "PUT",
        body: JSON.stringify({ enabled }),
      });
      toast(t("sec.ruleSaved"));
      onUpdated();
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function createRule(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/security/rules", {
        method: "POST",
        body: JSON.stringify({ ...newRule, enabled: true }),
      });
      setNewRule({ name: "", attackType: "sensitive_scan", severity: "high", target: "path", pattern: "" });
      toast(t("sec.ruleSaved"));
      onUpdated();
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  async function deleteRule(id: number) {
    try {
      await apiFetch(`/api/security/rules/${id}`, { method: "DELETE" });
      toast(t("sec.ruleDeleted"));
      onUpdated();
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  }

  return (
    <Modal open={open} title={t("sec.policyTitle")} subtitle={t("sec.policySub")} onClose={onClose}>
      <div className="space-y-5 text-xs">
        <form onSubmit={savePolicy} className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-slate-950/50">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <Shield className="h-4 w-4 text-sky-500" />
            <span>CC 频控与白名单策略</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-slate-500">{t("sec.ccWindowSec")}</label>
              <Input
                type="number"
                min={1}
                max={300}
                disabled={!isAdmin}
                value={policy.ccWindowSec}
                onChange={(e) => setPolicy({ ...policy, ccWindowSec: Number(e.target.value) })}
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-500">{t("sec.ccThreshold")}</label>
              <Input
                type="number"
                min={5}
                max={10000}
                disabled={!isAdmin}
                value={policy.ccThreshold}
                onChange={(e) => setPolicy({ ...policy, ccThreshold: Number(e.target.value) })}
                className="font-mono"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-slate-500">{t("sec.ipWhitelist")}</label>
            <Textarea
              rows={2}
              disabled={!isAdmin}
              value={whitelistText}
              onChange={(e) => setWhitelistText(e.target.value)}
              placeholder="127.0.0.1, 10.0.0.1"
              className="font-mono text-xs"
            />
          </div>
          {isAdmin && (
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={savingPolicy}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </form>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-slate-700 dark:text-slate-200">{t("sec.rulesList")} ({rules.length})</h4>
          </div>
          <div className="space-y-2">
            {rules.map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-slate-200/80 bg-white/80 p-3 dark:border-white/[0.08] dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Switch checked={r.enabled} disabled={!isAdmin} onChange={(v) => void toggleRule(r, v)} />
                    <span className="font-semibold">{r.name}</span>
                    <Badge tone="violet">{t(`sec.type.${r.attackType}` as I18nKey)}</Badge>
                    <Badge tone={r.severity === "critical" || r.severity === "high" ? "rose" : "amber"}>
                      {t(`sev.${r.severity}` as I18nKey)}
                    </Badge>
                    <Badge tone="slate">{r.isBuiltin ? t("sec.builtinTag") : t("sec.customTag")}</Badge>
                  </div>
                  {isAdmin && !r.isBuiltin && (
                    <button type="button" onClick={() => void deleteRule(r.id)} className="text-slate-400 hover:text-rose-500">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-1.5 truncate rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-600 dark:bg-white/[0.05] dark:text-slate-400" title={r.pattern}>
                  [{r.target}] /{r.pattern}/i
                </div>
              </div>
            ))}
          </div>
        </div>

        {isAdmin && (
          <form onSubmit={createRule} className="space-y-2.5 rounded-xl border border-sky-500/25 bg-sky-500/5 p-3.5">
            <div className="font-semibold text-sky-600 dark:text-sky-300">{t("sec.addRule")}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                value={newRule.name}
                onChange={(e) => setNewRule({ ...newRule, name: e.target.value })}
                placeholder={t("sec.ruleName")}
                required
              />
              <Select
                size="sm"
                className="w-full"
                value={newRule.attackType}
                onChange={(v) => setNewRule({ ...newRule, attackType: v as SecurityRuleRow["attackType"] })}
                options={RULE_ATTACK_TYPES.map((tp) => ({ value: tp, label: t(`sec.type.${tp}` as I18nKey) }))}
              />
              <Select
                size="sm"
                className="w-full"
                value={newRule.severity}
                onChange={(v) => setNewRule({ ...newRule, severity: v as AttackSeverity })}
                options={ATTACK_SEVERITIES.map((s) => ({ value: s, label: t(`sev.${s}` as I18nKey) }))}
              />
              <Select
                size="sm"
                className="w-full"
                value={newRule.target}
                onChange={(v) => setNewRule({ ...newRule, target: v as "path" | "ua" })}
                options={[
                  { value: "path", label: t("sec.targetPath") },
                  { value: "ua", label: t("sec.targetUa") },
                ]}
              />
            </div>
            <Input
              value={newRule.pattern}
              onChange={(e) => setNewRule({ ...newRule, pattern: e.target.value })}
              placeholder={t("sec.rulePattern")}
              className="font-mono"
              required
            />
            <div className="flex justify-end">
              <Button type="submit" size="sm">
                <Plus className="h-3.5 w-3.5" /> {t("sec.addRule")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
