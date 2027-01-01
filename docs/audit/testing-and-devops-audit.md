# Testing & DevOps Audit

**Scope:** `.github/workflows/ci.yml`, `docker-compose*.yml`, `apps/*/Dockerfile`, `package.json`, workspace test suites

## 1. Test Suite Inventory (Executed 2026-12-31)

| Package                     | Command                        | Passed | Failed | Skipped | Notes                                                                                     |
| --------------------------- | ------------------------------ | ------ | ------ | ------- | ----------------------------------------------------------------------------------------- |
| `packages/shared`           | `vitest run`                   | 10     | 0      | 0       | `test/focus-report.test.ts` (pure unit tests)                                             |
| `packages/ai-core`          | `vitest run --passWithNoTests` | 0      | 0      | 0       | No test files                                                                             |
| `packages/embedding-engine` | `vitest run --passWithNoTests` | 0      | 0      | 0       | No test files                                                                             |
| `packages/ui`               | `vitest run --passWithNoTests` | 0      | 0      | 0       | No test files                                                                             |
| `apps/web`                  | `vitest run`                   | 1      | 0      | 0       | `src/App.test.tsx` (mocks axios, does not render components)                              |
| `apps/api`                  | `vitest run`                   | 106    | **1**  | **55**  | 15 test files: 13 passed, 1 failed (`rate-limit.test.ts`), 1 skipped (`decision.test.ts`) |

### Root Causes of API Test Issues

1. **55 Skipped Tests (`it.skipIf(!userId)`):** In `auth.test.ts`, `context.test.ts`, `events.test.ts`, `decision.test.ts`, `feedback.test.ts`, `memory.test.ts`, `retrieval.test.ts`, `embedding.test.ts`, and `critic.test.ts`, `it.skipIf(!userId)` is evaluated at **collection time** before `beforeAll` populates `userId`. All 55 DB integration tests are permanently skipped even when PostgreSQL is healthy.
2. **1 Failing Test (`rate-limit.test.ts:351`):** Test #5 (`should reset quota after window expires`) fails with `429` instead of `404` when Redis is running because prior tests leave `rl:ip:127.0.0.1:global` in Redis without flushing keys between tests.
3. **Database Isolation:** `apps/api/vitest.config.ts:5` defaults to `interruptiq` (CI DB name), while `.env.example` uses `interrupt_iq`. There is no separate test database reset/isolation helper.

## 2. CI/CD & DevOps Findings (`.github/workflows/ci.yml`)

- **Schema Push vs. Migrations:** Line 45 runs `pnpm --filter api exec prisma db push` instead of `prisma migrate deploy`, leaving the 4 SQL migrations in `apps/api/prisma/migrations/` untested in CI.
- **Missing Redis Service:** `ci.yml` defines a `postgres` service but no `redis` service, so Redis-backed rate-limiting and caching paths only run in-memory fallback in CI.
- **False-Green Lint & Typecheck:**
  - `pnpm run lint` executes `pnpm --filter "*" lint`, which exits `0` because zero workspace packages define a `lint` script and no ESLint config exists.
  - `pnpm exec tsc --noEmit` on root `tsconfig.json` (`"files": []`) exits `0` without `-b`.
- **Docker Issues:**
  - `apps/api/Dockerfile` builds and copies `packages/embedding-engine/dist` and `apps/api/dist`, omitting `packages/shared/dist` and `packages/ai-core/dist` required at runtime.
  - `docker-compose.yml` uses obsolete `version: '3.8'` attribute and mounts no dev source volumes.
- **Missing Infrastructure:** No Playwright E2E, accessibility (`axe`), visual regression, performance/load tests, AI eval harness, Dependabot/Renovate, CodeQL/secret scanning, or CD/staging/monitoring pipelines.
