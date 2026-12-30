import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/cn";

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { className?: string; children: React.ReactNode }) {
  return (
    <div
      {...props}
      className={cn(
        "min-w-0 rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm backdrop-blur-md transition-colors",
        "dark:border-white/[0.08] dark:bg-slate-900/75 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_8px_24px_rgba(2,6,23,0.35)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
}) {
  const styles = {
    primary:
      "bg-gradient-to-b from-sky-400 to-sky-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(14,165,233,0.3)] hover:from-sky-400 hover:to-sky-500",
    secondary:
      "border border-slate-200/90 bg-white/90 text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-200 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] dark:hover:border-white/20 dark:hover:bg-slate-800",
    danger:
      "bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_14px_rgba(244,63,94,0.25)] hover:from-rose-500 hover:to-rose-700",
    ghost: "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]",
  };
  const sizes = { sm: "px-3 py-1.5 text-xs", md: "px-4 py-2 text-sm" };
  return (
    <button
      {...props}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl font-medium transition active:scale-[0.98] disabled:opacity-50",
        styles[variant],
        sizes[size],
        className
      )}
    />
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        "w-full rounded-xl border border-slate-200/90 bg-white/90 px-3 py-2 text-sm text-slate-900 shadow-xs outline-none transition",
        "placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20",
        "dark:border-white/10 dark:bg-slate-950/80 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400/70",
        className
      )}
    />
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn(
        "w-full rounded-xl border border-slate-200/90 bg-white/90 px-3 py-2 text-sm text-slate-900 shadow-xs outline-none transition",
        "placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20",
        "dark:border-white/10 dark:bg-slate-950/80 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400/70",
        className
      )}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex shrink-0 items-center gap-2 text-left text-xs font-medium text-slate-700 disabled:opacity-50 dark:text-slate-200"
    >
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200",
          checked ? "bg-sky-500 shadow-[0_0_10px_rgba(14,165,233,0.4)]" : "bg-slate-300 dark:bg-slate-700"
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200",
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          )}
        />
      </span>
      {label && <span className="whitespace-nowrap">{label}</span>}
    </button>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  dotColor?: string;
}

export function Select({
  value,
  onChange,
  options,
  placeholder = "Select...",
  className,
  size = "md",
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  className?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const spaceBelow = window.innerHeight - rect.bottom;
      const estHeight = Math.min(240, options.length * 34 + 12);
      const top = spaceBelow >= estHeight || spaceBelow >= 140 ? rect.bottom + 6 : Math.max(8, rect.top - estHeight - 6);
      setMenuPos({ top, left: rect.left, width: Math.max(rect.width, 148) });
    };
    updatePos();
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => (h + 1) % Math.max(1, options.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => (h - 1 + options.length) % Math.max(1, options.length));
      } else if (e.key === "Enter" && options[highlight]) {
        e.preventDefault();
        onChange(options[highlight].value);
        setOpen(false);
      }
    };
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, highlight, options, onChange]);

  return (
    <div ref={rootRef} className={cn("relative inline-block min-w-0", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          const idx = Math.max(0, options.findIndex((o) => o.value === value));
          setHighlight(idx);
          setOpen((v) => !v);
        }}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/90 text-left text-slate-900 shadow-xs outline-none transition",
          "hover:border-slate-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20",
          "dark:border-white/10 dark:bg-slate-950/85 dark:text-slate-100 dark:hover:border-white/20 dark:focus:border-sky-400/70",
          size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-sm"
        )}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {selected?.dotColor && (
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className="truncate">{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150", open && "rotate-180")} />
      </button>

      {open && menuPos && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
          className="animate-pop-in fixed z-[100] max-h-60 overflow-y-auto rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-xl shadow-slate-900/15 backdrop-blur-xl dark:border-white/12 dark:bg-slate-900/95 dark:shadow-2xl dark:shadow-black/60"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition",
                  idx === highlight
                    ? "bg-sky-500/15 text-sky-600 dark:text-sky-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2 truncate">
                  {opt.dotColor && (
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: opt.dotColor }} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-sky-500" />}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
}

export function Badge({
  tone = "slate",
  children,
}: {
  tone?: "emerald" | "rose" | "amber" | "sky" | "violet" | "slate";
  children: React.ReactNode;
}) {
  const tones = {
    emerald: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/25",
    rose: "bg-rose-500/12 text-rose-600 dark:text-rose-300 border-rose-500/25",
    amber: "bg-amber-500/12 text-amber-600 dark:text-amber-300 border-amber-500/25",
    sky: "bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/25",
    violet: "bg-violet-500/12 text-violet-600 dark:text-violet-300 border-violet-500/25",
    slate: "bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/25",
  };
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", tones[tone])}>
      {children}
    </span>
  );
}

export function MetricBar({
  label,
  percent,
  detail,
}: {
  label: string;
  percent: number | null;
  detail?: string;
}) {
  const safe = percent === null || !Number.isFinite(percent) ? 0 : Math.max(0, Math.min(100, percent));
  const barColor =
    safe >= 85
      ? "from-rose-500 to-pink-500"
      : safe >= 60
        ? "from-amber-400 to-orange-500"
        : "from-emerald-400 to-sky-500";
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
        <span className="shrink-0 whitespace-nowrap font-medium text-slate-500 dark:text-slate-400">{label}</span>
        <span className="tabular-nums min-w-0 truncate font-mono font-semibold text-slate-800 dark:text-slate-100">
          {percent === null ? "-" : `${safe.toFixed(1)}%`}
          {detail ? <span className="ml-1 font-normal text-slate-400">({detail})</span> : null}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
        <div
          className={cn("h-full rounded-full bg-gradient-to-r transition-all duration-500", barColor)}
          style={{ width: `${Math.max(percent === null ? 0 : 3, safe)}%` }}
        />
      </div>
    </div>
  );
}

export function RingGauge({
  value,
  label,
  size = 54,
}: {
  value: number | null;
  label: string;
  size?: number;
}) {
  const safe = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(100, value));
  const stroke = 5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - safe / 100);
  const strokeColor = safe >= 85 ? "#f43f5e" : safe >= 60 ? "#f59e0b" : "#38bdf8";

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-slate-200 dark:text-white/10" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-all duration-500"
          />
        </svg>
        <span className="tabular-nums absolute inset-0 flex items-center justify-center font-mono text-[11px] font-semibold">
          {value === null ? "-" : `${Math.round(safe)}%`}
        </span>
      </div>
      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{label}</span>
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "sky",
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ReactNode;
  tone?: "sky" | "emerald" | "rose" | "amber";
}) {
  const styles = {
    sky: {
      icon: "bg-sky-500/15 text-sky-500 ring-1 ring-sky-500/25",
      glow: "from-sky-500/10 via-transparent to-transparent",
    },
    emerald: {
      icon: "bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/25",
      glow: "from-emerald-500/10 via-transparent to-transparent",
    },
    rose: {
      icon: "bg-rose-500/15 text-rose-500 ring-1 ring-rose-500/25",
      glow: "from-rose-500/10 via-transparent to-transparent",
    },
    amber: {
      icon: "bg-amber-500/15 text-amber-500 ring-1 ring-amber-500/25",
      glow: "from-amber-500/10 via-transparent to-transparent",
    },
  };
  return (
    <Card className="relative overflow-hidden">
      <div className={cn("pointer-events-none absolute inset-0 bg-gradient-to-br opacity-80", styles[tone].glow)} />
      <div className="relative flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
          <div className="tabular-nums mt-1 text-2xl font-bold tracking-tight">{value}</div>
          {sub && <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{sub}</div>}
        </div>
        <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", styles[tone].icon)}>
          {icon}
        </div>
      </div>
    </Card>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md"
    >
      <div className="animate-pop-in flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-white/12 dark:bg-slate-900 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_64px_rgba(0,0,0,0.65)]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-6 py-4 dark:border-white/[0.08]">
          <div>
            <h3 className="text-base font-semibold tracking-tight">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/[0.08] dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/25 bg-rose-500/8 p-3.5 text-sm text-slate-700 dark:text-slate-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <p className="leading-relaxed">{message}</p>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button type="button" variant="danger" size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
