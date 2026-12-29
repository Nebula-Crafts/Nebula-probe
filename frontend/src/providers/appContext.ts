import { createContext, useContext } from "react";
import type { TelemetryFrame, UserRole } from "@shared/contracts";
import type { I18nKey, Lang } from "@/lib/i18n";

export interface SessionUser {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
}

export interface AppContextValue {
  user: SessionUser | null;
  authReady: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: I18nKey) => string;
  dark: boolean;
  toggleTheme: () => void;
  toast: (message: string, tone?: "ok" | "error") => void;
  wsConnected: boolean;
  liveFrames: Record<number, TelemetryFrame[]>;
  liveRevision: number;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProviders");
  return ctx;
}
