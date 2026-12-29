import { Link, NavLink, Outlet } from "react-router-dom";
import {
  Activity,
  ExternalLink,
  Globe,
  Languages,
  LayoutDashboard,
  LogOut,
  Moon,
  Radio,
  Server,
  Settings,
  ShieldAlert,
  Sun,
} from "lucide-react";
import { useApp } from "@/providers/appContext";
import { cn } from "@/lib/cn";

export default function Layout() {
  const { user, logout, lang, setLang, t, dark, toggleTheme, wsConnected } = useApp();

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
        <div className="mx-auto flex h-15 max-w-[1400px] items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2.5 font-bold tracking-tight">
              <img src="/logo.svg" alt="Nebula-probe" className="h-8 w-8 rounded-lg" />
              <span className="bg-gradient-to-r from-sky-500 to-indigo-500 bg-clip-text text-lg text-transparent">
                {t("brand")}
              </span>
            </Link>
            <nav className="hidden items-center gap-1 md:flex">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition",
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

          <div className="flex items-center gap-2">
            <span
              className={cn(
                "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex",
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
                className="hidden items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900 lg:inline-flex"
              >
                <Activity className="h-3.5 w-3.5" />
                {t("nav.publicStatus")}
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}

            <button
              onClick={() => setLang(lang === "zh" ? "en" : "zh")}
              className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900"
              title="Switch Language"
            >
              <Languages className="h-4 w-4" />
            </button>

            <button
              onClick={toggleTheme}
              className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900"
              title="Toggle Theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {user && (
              <button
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
        <nav className="no-scrollbar flex gap-1 overflow-x-auto border-t border-slate-200/70 px-3 py-1.5 md:hidden dark:border-slate-800/70">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium",
                  isActive ? "bg-sky-500/15 text-sky-500" : "text-slate-500"
                )
              }
            >
              <item.icon className="h-3.5 w-3.5" />
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
