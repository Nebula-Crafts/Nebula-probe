import { spawnSync } from "node:child_process";

const stages: Array<{ name: string; cmd: string; args: string[] }> = [
  { name: "TypeScript Strict Check", cmd: "pnpm", args: ["run", "typecheck"] },
  { name: "ESLint Zero-Warning Gate", cmd: "pnpm", args: ["exec", "eslint", "--max-warnings=0", "shared", "backend/src", "frontend/src"] },
  { name: "Vitest Functional + Security-Leak + Stress + Regressions", cmd: "pnpm", args: ["run", "test"] },
  { name: "Production Build (Frontend + Backend Bundle)", cmd: "pnpm", args: ["run", "build"] },
];

console.log("=== Nebula-probe Automated QA Suite ===");
let failed = false;

for (const stage of stages) {
  console.log(`\n▶ [${stage.name}]`);
  const res = spawnSync(stage.cmd, stage.args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    console.error(`✖ Stage FAILED: ${stage.name} (exit ${res.status})`);
    failed = true;
    break;
  }
  console.log(`✔ Stage PASSED: ${stage.name}`);
}

process.exit(failed ? 1 : 0);
