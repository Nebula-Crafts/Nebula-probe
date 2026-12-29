import React, { useCallback, useEffect, useRef, useState } from "react";
import type { ServerLiveEvent, TelemetryFrame } from "@shared/contracts";
import { apiFetch, getStoredToken, setStoredToken } from "@/lib/api";
import { DICT, type I18nKey, type Lang } from "@/lib/i18n";
import { AppContext, type SessionUser } from "./appContext";

interface ToastItem {
  id: number;
  message: string;
  tone: "ok" | "error";
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem("nebula:lang") === "en" ? "en" : "zh"));
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("nebula:theme");
    return saved ? saved === "dark" : true;
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveFrames, setLiveFrames] = useState<Record<number, TelemetryFrame[]>>({});
  const [liveRevision, setLiveRevision] = useState(0);
  const toastSeq = useRef(1);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("nebula:theme", dark ? "dark" : "light");
  }, [dark]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    localStorage.setItem("nebula:lang", next);
  }, []);

  const t = useCallback((key: I18nKey) => DICT[lang][key] ?? key, [lang]);

  const toast = useCallback((message: string, tone: "ok" | "error" = "ok") => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((item) => item.id !== id)), 3200);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    apiFetch<{ user: SessionUser }>("/api/auth/me")
      .then((res) => setUser(res.user))
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    const onUnauth = () => setUser(null);
    window.addEventListener("nebula:unauthorized", onUnauth);
    return () => window.removeEventListener("nebula:unauthorized", onUnauth);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await apiFetch<{ token: string; user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setLiveFrames({});
  }, []);

  useEffect(() => {
    if (!user) {
      setWsConnected(false);
      return;
    }
    const token = getStoredToken();
    if (!token) return;

    let active = true;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (!active) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/api/live?token=${encodeURIComponent(token)}`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (active) retryTimer = setTimeout(connect, 2000);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerLiveEvent;
          if (msg.kind === "snapshot") {
            setLiveFrames(msg.agents);
          } else if (msg.kind === "telemetry") {
            setLiveFrames((prev) => {
              const list = prev[msg.agentId] ? [...prev[msg.agentId], msg.frame] : [msg.frame];
              return { ...prev, [msg.agentId]: list.slice(-180) };
            });
          } else {
            setLiveRevision((n) => n + 1);
          }
        } catch {
          // Ignore invalid WS packet
        }
      };
    };

    connect();
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [user]);

  return (
    <AppContext.Provider
      value={{
        user,
        authReady,
        login,
        logout,
        lang,
        setLang,
        t,
        dark,
        toggleTheme: () => setDark((d) => !d),
        toast,
        wsConnected,
        liveFrames,
        liveRevision,
      }}
    >
      {children}
      <div className="fixed right-4 bottom-4 z-50 flex flex-col gap-2">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg backdrop-blur ${
              item.tone === "error"
                ? "border-rose-500/40 bg-rose-950/90 text-rose-100"
                : "border-emerald-500/40 bg-slate-900/90 text-emerald-200"
            }`}
          >
            {item.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
