import crypto from "node:crypto";
import {
  agentAlertRuleSchema,
  channelConfigSchema,
  monitorAlertRuleSchema,
  type AgentAlertRule,
  type ChannelConfig,
  type MonitorAlertRule,
} from "../../../shared/contracts";
import { renderEmailHtml, renderTemplate } from "../../../shared/notifications";
import type { AppDatabase } from "../db/sqlite";

interface ChannelRow {
  id: number;
  user_id: number;
  name: string;
  type: string;
  config_json: string;
  enabled: number;
}

export class NotifierService {
  constructor(private readonly db: AppDatabase) {}

  resolveMonitorRules(userId: number, monitorId: number): MonitorAlertRule | null {
    const item = this.db.get<{ mode: string; rules_json: string }>(
      "SELECT mode, rules_json FROM notification_rules WHERE user_id = ? AND scope = 'monitor' AND target_id = ?",
      userId,
      monitorId
    );
    if (item?.mode === "off") return null;
    if (item?.mode === "custom") {
      const parsed = monitorAlertRuleSchema.safeParse(JSON.parse(item.rules_json));
      return parsed.success && parsed.data.enabled ? parsed.data : null;
    }
    const global = this.db.get<{ rules_json: string }>(
      "SELECT rules_json FROM notification_rules WHERE user_id = ? AND scope = 'global_monitor' AND target_id = 0",
      userId
    );
    const parsed = monitorAlertRuleSchema.safeParse(global ? JSON.parse(global.rules_json) : {});
    return parsed.success && parsed.data.enabled ? parsed.data : null;
  }

  resolveAgentRules(userId: number, agentId: number): AgentAlertRule | null {
    const item = this.db.get<{ mode: string; rules_json: string }>(
      "SELECT mode, rules_json FROM notification_rules WHERE user_id = ? AND scope = 'agent' AND target_id = ?",
      userId,
      agentId
    );
    if (item?.mode === "off") return null;
    if (item?.mode === "custom") {
      const parsed = agentAlertRuleSchema.safeParse(JSON.parse(item.rules_json));
      return parsed.success && parsed.data.enabled ? parsed.data : null;
    }
    const global = this.db.get<{ rules_json: string }>(
      "SELECT rules_json FROM notification_rules WHERE user_id = ? AND scope = 'global_agent' AND target_id = 0",
      userId
    );
    const parsed = agentAlertRuleSchema.safeParse(global ? JSON.parse(global.rules_json) : {});
    return parsed.success && parsed.data.enabled ? parsed.data : null;
  }

  async dispatch(
    userId: number,
    type: "monitor" | "agent" | "security" | "ports",
    targetId: number | null,
    channelIds: readonly number[],
    variables: Record<string, string | number>
  ): Promise<void> {
    if (channelIds.length === 0) return;
    const tpl = this.db.get<{ subject: string; content: string }>(
      "SELECT subject, content FROM notification_templates WHERE type = ? AND (user_id = ? OR is_default = 1) ORDER BY is_default ASC, id DESC LIMIT 1",
      type,
      userId
    );
    const subject = renderTemplate(tpl?.subject ?? "[Nebula-probe] ${name}", variables);
    const content = renderTemplate(tpl?.content ?? "${details}", variables);

    const placeholders = channelIds.map(() => "?").join(",");
    const channels = this.db.all<ChannelRow>(
      `SELECT * FROM notification_channels WHERE user_id = ? AND enabled = 1 AND id IN (${placeholders})`,
      userId,
      ...channelIds
    );

    await Promise.all(
      channels.map(async (ch) => {
        const parsed = channelConfigSchema.safeParse({ type: ch.type, ...JSON.parse(ch.config_json) });
        const result = parsed.success
          ? await this.sendViaChannel(parsed.data, subject, content)
          : { ok: false, error: "Invalid channel configuration" };
        this.db.run(
          "INSERT INTO notification_history (user_id, type, target_id, channel_id, status, subject, content, error, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          userId,
          type,
          targetId,
          ch.id,
          result.ok ? "sent" : "failed",
          subject,
          content,
          result.error ?? null,
          new Date().toISOString()
        );
      })
    );
  }

  async sendViaChannel(config: ChannelConfig, subject: string, content: string): Promise<{ ok: boolean; error?: string }> {
    try {
      switch (config.type) {
        case "resend": {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: `${config.fromName || "Nebula-probe"} <${config.from}>`,
              to: config.to,
              subject,
              text: content,
              html: renderEmailHtml(subject, content),
            }),
          });
          return res.ok ? { ok: true } : { ok: false, error: `Resend HTTP ${res.status}` };
        }
        case "telegram": {
          const res = await fetch(`https://api.telegram.org/bot${config.botToken}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: config.chatId, text: `${subject}\n\n${content}` }),
          });
          return res.ok ? { ok: true } : { ok: false, error: `Telegram HTTP ${res.status}` };
        }
        case "feishu": {
          const payload: Record<string, unknown> = {
            msg_type: "text",
            content: { text: `${subject}\n\n${content}` },
          };
          if (config.secret) {
            const ts = Math.floor(Date.now() / 1000).toString();
            payload.timestamp = ts;
            payload.sign = crypto.createHmac("sha256", `${ts}\n${config.secret}`).digest("base64");
          }
          const res = await fetch(config.webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          return res.ok ? { ok: true } : { ok: false, error: `Feishu HTTP ${res.status}` };
        }
        case "wecom": {
          const res = await fetch(config.webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              msgtype: "markdown",
              markdown: { content: `### ${subject}\n${content}` },
            }),
          });
          return res.ok ? { ok: true } : { ok: false, error: `WeCom HTTP ${res.status}` };
        }
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
