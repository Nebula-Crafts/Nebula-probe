import type { DiskMetric, NetMetric, TrafficMode } from "./contracts";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[i]}`;
}

export function formatRate(bytesPerSec: number): string {
  return `${formatBytes(Math.max(0, bytesPerSec))}/s`;
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "-";
  if (ms < 1) return `${(ms * 1000).toFixed(0)} µs`;
  if (ms < 100) return `${ms.toFixed(2)} ms`;
  return `${Math.round(ms)} ms`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return "-";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function computeDiskSummary(disks: readonly DiskMetric[]): { total: number; used: number; percent: number } {
  const seen = new Set<string>();
  let total = 0;
  let used = 0;
  for (const d of disks) {
    if (seen.has(d.device) || d.total <= 0) continue;
    seen.add(d.device);
    total += d.total;
    used += d.used;
  }
  return { total, used, percent: total > 0 ? Number(((used / total) * 100).toFixed(1)) : 0 };
}

export function computeNetworkTotals(
  networks: readonly NetMetric[],
  selected: readonly string[] = []
): { upload: number; download: number; rxRate: number; txRate: number } {
  const seen = new Set<string>();
  let upload = 0;
  let download = 0;
  let rxRate = 0;
  let txRate = 0;
  for (const n of networks) {
    if (seen.has(n.iface)) continue;
    const match = selected.length > 0 ? selected.includes(n.iface) : !/^(lo\d*|loopback)/i.test(n.iface);
    if (!match) continue;
    seen.add(n.iface);
    upload += n.bytesSent;
    download += n.bytesRecv;
    rxRate += n.rxRate;
    txRate += n.txRate;
  }
  return { upload, download, rxRate, txRate };
}

export function billedTrafficBytes(upload: number, download: number, mode: TrafficMode): number {
  switch (mode) {
    case "upload": return upload;
    case "download": return download;
    case "max": return Math.max(upload, download);
    case "sum": return upload + download;
  }
}

export function daysUntil(due: string, today = new Date().toISOString().slice(0, 10)): number {
  return Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
}

export function extendMonths(date: string, months: number): string {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months, 1);
  const last = new Date(d);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(day, last.getUTCDate()));
  return d.toISOString().slice(0, 10);
}
