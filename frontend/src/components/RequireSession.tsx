import { Navigate, Outlet } from "react-router-dom";
import { useApp } from "@/providers/appContext";

export default function RequireSession() {
  const { user, authReady } = useApp();
  if (!authReady) return <div className="py-24 text-center text-sm text-slate-400">Loading...</div>;
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}
