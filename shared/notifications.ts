export interface NotificationTemplateDef {
  readonly type: "monitor" | "agent" | "security" | "ports";
  readonly name: string;
  readonly subject: string;
  readonly content: string;
}

export const DEFAULT_TEMPLATES: readonly NotificationTemplateDef[] = Object.freeze([
  {
    type: "monitor",
    name: "网站监控默认模板",
    subject: "[Nebula-probe] ${name} 状态变更：${status}",
    content: "监控项：${name}\n地址：${url}\n状态：${previous_status} → ${status}\n响应耗时：${response_time}\n状态码：${status_code}\n错误信息：${error}\n时间：${time}",
  },
  {
    type: "agent",
    name: "主机监控默认模板",
    subject: "[Nebula-probe] 主机 ${name} 告警：${status}",
    content: "主机：${name} (${hostname})\n事件：${status}\n详情：${details}\n时间：${time}",
  },
  {
    type: "security",
    name: "Web 攻击告警模板",
    subject: "[Nebula-probe] 检测到 ${attack_type} 攻击 · ${name}",
    content: "受攻击主机：${name}\n攻击类型：${attack_type} (${severity})\n攻击源 IP：${source_ip}\n目标路径：${path}\n命中规则：${rule_name}\n频次：${hit_count}\n时间：${time}",
  },
  {
    type: "ports",
    name: "端口暴露告警模板",
    subject: "[Nebula-probe] 主机 ${name} 端口开放变更",
    content: "主机：${name}\n详情：${details}\n时间：${time}",
  },
]);

export function renderTemplate(template: string, variables: Record<string, string | number>): string {
  return template.replace(/\$\{(\w+)\}/g, (_, key: string) => String(variables[key] ?? ""));
}

export function renderEmailHtml(subject: string, body: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const rows = body
    .split("\n")
    .filter(Boolean)
    .map((line) => `<p style="margin:6px 0;color:#334155;font-size:14px;line-height:1.6;">${esc(line)}</p>`)
    .join("");
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#f8fafc;padding:24px;"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;"><h2 style="margin:0 0 12px;color:#0f172a;font-size:18px;">${esc(subject)}</h2>${rows}<hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;"/><p style="margin:0;color:#94a3b8;font-size:12px;">Nebula-probe Monitoring</p></div></body></html>`;
}
