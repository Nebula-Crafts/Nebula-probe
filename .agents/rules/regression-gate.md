---
trigger: always_on
---

# Permanent Bug Regression & QA Gate

1. Whenever a bug, security flaw, data/memory leak, or UI defect is fixed in `Nebula-probe`, you **MUST** add a permanent automated regression test with the next sequential ID (`REG-NNN`) in `backend/tests/regression.test.ts` (or `shared/*.test.ts`) that reproduces the exact failure mode and asserts the fix.
2. Never remove or skip existing `REG-NNN` tests.
3. Before declaring any code change complete, run `pnpm run qa` and verify 0 TypeScript errors, 0 ESLint warnings/errors, 100% Vitest pass (functional, security-leak, stress-leak, and all `REG-NNN` regressions), and successful production build.
