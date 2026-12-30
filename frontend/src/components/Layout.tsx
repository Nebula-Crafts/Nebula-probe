import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  ExternalLink,
  Globe,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Radio,
  Server,
  Settings,
  ShieldAlert,
  Sun,
  X,
} from "lucide-react";
import { useApp } from "@/providers/appContext";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui";

export default function Layout() {
  const { user, logout, lang, setLang, t, dark, toggleTheme, wsConnected } = useApp();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const navItems = [
    { to: "/", label: t("nav.dashboard"), icon: LayoutDashboard, end: true },
    { to: "/monitors", label: t("nav.monitors"), icon: Globe, end: false },
    { to: "/agents", label: t("nav.agents"), icon: Server, end: false },
    { to: "/security", label: t("nav.security"), icon: ShieldAlert, end: false },
    { to: "/settings", label: t("nav.settings"), icon: Settings, end: false },
  ];

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(56,189,248,0.08),_transparent_55%)] bg-slate-50 text-slate-900 dark:bg-[#050814] dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#050814]/80">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-3 px-3 sm:h-15 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-5">
            <button
              type="button"
              data-testid="mobile-menu-trigger"
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white/80 text-slate-700 transition hover:bg-slate-100 lg:hidden dark:border-white/10 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <Link to="/" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap font-bold tracking-tight">
              <img src="/logo.svg" alt="Nebula-probe" className="h-8 w-8 rounded-lg" />
              <span className="bg-gradient-to-r from-sky-500 to-indigo-500 bg-clip-text text-lg text-transparent">
                {t("brand")}
              </span>
            </Link>

            <nav className="hidden items-center gap-1 lg:flex">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-sm font-medium transition xl:px-3",
                      isActive
                        ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900"
                    )
                  }
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span
              className={cn(
                "hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex",
                wsConnected
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
              )}
            >
              <Radio className={cn("h-3 w-3", wsConnected && "animate-pulse")} />
              {wsConnected ? t("live.connected") : t("live.reconnecting")}
            </span>

            {user && (
              <Link
                to={`/status/public/${user.id}`}
                target="_blank"
                className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900 xl:inline-flex"
              >
                <Activity className="h-3.5 w-3.5" />
                {t("nav.publicStatus")}
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}

            <button
              type="button"
              onClick={() => setLang(lang === "zh" ? "en" : "zh")}
              className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900"
              title="Switch Language"
            >
              <Languages className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900"
              title="Toggle Theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {user && (
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-rose-500/10 hover:text-rose-500 dark:text-slate-300"
                title={t("nav.logout")}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">{user.username}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile & Tablet Slide-Over Side Navigation Drawer (Default Closed) */}
      <div
        className={cn(
          "fixed inset-0 z-50 transition-opacity duration-200 lg:hidden",
          drawerOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        )}
        aria-hidden={!drawerOpen}
      >
        <div
          onClick={() => setDrawerOpen(false)}
          className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
        />
        <aside
          data-testid="mobile-nav-drawer"
          className={cn(
            "pb-safe relative flex h-full w-72 max-w-[82vw] flex-col justify-between border-r border-slate-200/80 bg-white/95 shadow-2xl backdrop-blur-xl transition-transform duration-200 ease-out dark:border-white/10 dark:bg-[#070b18]/95",
            drawerOpen ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <div className="flex flex-col gap-4 p-4">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-3 dark:border-white/[0.08]">
              <Link to="/" onClick={() => setDrawerOpen(false)} className="flex items-center gap-2.5 font-bold tracking-tight">
                <img src="/logo.svg" alt="Nebula-probe" className="h-8 w-8 rounded-lg" />
                <span className="bg-gradient-to-r from-sky-500 to-indigo-500 bg-clip-text text-lg text-transparent">
                  {t("brand")}
                </span>
              </Link>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setDrawerOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.08] dark:hover:text-slate-200"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200/75 bg-slate-50/80 px-3 py-2 text-xs dark:border-white/[0.06] dark:bg-slate-900/70">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                <Radio className={cn("h-3.5 w-3.5", wsConnected ? "animate-pulse text-emerald-500" : "text-amber-500")} />
                {wsConnected ? t("live.connected") : t("live.reconnecting")}
              </span>
              <Badge tone={wsConnected ? "emerald" : "amber"}>{wsConnected ? t("status.active") : t("status.pending")}</Badge>
            </div>

            <nav className="flex flex-col gap-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setDrawerOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition",
                      isActive
                        ? "bg-sky-500/15 text-sky-600 shadow-xs dark:text-sky-400"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                    )
                  }
                >
                  <item.icon className="h-4.5 w-4.5 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>

            {user && (
              <div className="border-t border-slate-200/70 pt-3 dark:border-white/[0.08]">
                <Link
                  to={`/status/public/${user.id}`}
                  target="_blank"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2.5">
                    <Activity className="h-4 w-4 text-emerald-500" />
                    {t("nav.publicStatus")}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                </Link>
              </div>
            )}
          </div>

          {user && (
            <div className="border-t border-slate-200/70 p-4 dark:border-white/[0.08]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{user.username}</div>
                  <div className="text-[11px] text-slate-400">
                    {user.role === "admin" ? t("role.admin") : t("role.user")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    logout();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-500 transition hover:bg-rose-500/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t("nav.logout")}
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>

      <main className="pb-safe mx-auto max-w-[1400px] px-3 py-5 sm:px-4 sm:py-6">
        <Outlet />
      </main>
    </div>
  );
}
