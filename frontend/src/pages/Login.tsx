import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/providers/appContext";
import { Button, Card, Input } from "@/components/ui";

export default function Login() {
  const { user, login, t, toast } = useApp();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [allowRegister, setAllowRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) navigate("/", { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    apiFetch<{ allowed: boolean }>("/api/auth/registration-status")
      .then((res) => setAllowRegister(res.allowed))
      .catch(() => {});
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "register") {
        await apiFetch("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ username, password, email }),
        });
        toast("Registration successful, signing in...");
      }
      await login(username, password);
      navigate("/", { replace: true });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Authentication failed", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-4">
      <Card className="w-full max-w-md border-slate-800 bg-slate-900/90 text-slate-100">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/logo.svg" alt="Nebula-probe" className="mb-3 h-14 w-14 rounded-2xl shadow-lg shadow-sky-500/20" />
          <h1 className="text-2xl font-bold tracking-tight">{t("auth.title")}</h1>
          <p className="mt-1 text-xs text-slate-400">{t("auth.subtitle")}</p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">{t("auth.username")}</label>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">{t("auth.password")}</label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Email</label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ops@example.com" />
            </div>
          )}
          <Button type="submit" disabled={loading} className="w-full">
            <ShieldCheck className="h-4 w-4" />
            {loading ? t("common.loading") : mode === "login" ? t("auth.login") : t("auth.register")}
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
          <span>{t("auth.defaultHint")}</span>
          {allowRegister && (
            <button
              type="button"
              onClick={() => setMode(mode === "login" ? "register" : "login")}
              className="text-sky-400 hover:underline"
            >
              {mode === "login" ? t("auth.register") : t("auth.login")}
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
