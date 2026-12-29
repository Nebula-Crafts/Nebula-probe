import type { UserRole } from "../../shared/contracts";
import type { AppConfig } from "./config";
import type { AppDatabase } from "./db/sqlite";
import type { NotifierService } from "./services/notifier";
import type { ProbeScheduler } from "./services/probeScheduler";
import type { TelemetryHub } from "./services/telemetryHub";

export interface AuthUser {
  readonly id: number;
  readonly username: string;
  readonly role: UserRole;
  readonly sessionVersion: string;
}

export interface AgentPrincipal {
  readonly id: number;
  readonly name: string;
  readonly createdBy: number;
  readonly token: string;
}

export interface AppDependencies {
  readonly config: AppConfig;
  readonly db: AppDatabase;
  readonly hub: TelemetryHub;
  readonly notifier: NotifierService;
  readonly scheduler: ProbeScheduler;
}

export type AppEnv = {
  Variables: AppDependencies & {
    user: AuthUser;
    agent: AgentPrincipal;
  };
};
