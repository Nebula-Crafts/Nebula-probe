import { createBrowserRouter, Navigate } from "react-router-dom";
import Layout from "@/components/Layout";
import RequireSession from "@/components/RequireSession";
import AgentDetail from "@/pages/AgentDetail";
import Agents from "@/pages/Agents";
import Dashboard from "@/pages/Dashboard";
import Login from "@/pages/Login";
import Monitors from "@/pages/Monitors";
import PublicStatus from "@/pages/PublicStatus";
import Security from "@/pages/Security";
import Settings from "@/pages/Settings";

export const router = createBrowserRouter([
  { path: "/login", element: <Login /> },
  { path: "/status/public/:userId", element: <PublicStatus /> },
  {
    element: <RequireSession />,
    children: [
      {
        element: <Layout />,
        children: [
          { path: "/", element: <Dashboard /> },
          { path: "/monitors", element: <Monitors /> },
          { path: "/agents", element: <Agents /> },
          { path: "/agents/:id", element: <AgentDetail /> },
          { path: "/security", element: <Security /> },
          { path: "/settings", element: <Settings /> },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);
