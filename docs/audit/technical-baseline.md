# InterruptIQ — Technical Baseline (Phase 0, Step 1)

**Audit Date:** 2026-12-31  
**Branch:** `chore/project-recovery` (based on `origin/main` at `21c5a3d`)  
**Repository:** `https://github.com/vedant21-ctr/interruptIQ.git`

## 1. Environment & Technology Stack

| Component  | Declared / Config                                | Observed Runtime / Resolved                | Notes                                                            |
| ---------- | ------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------- |
| Node.js    | `18+` / `20+` (`docs/SETUP.md`), `20` (CI)       | `v24.13.0`                                 | Local Node 24 works; `.nvmrc` / `engines` missing                |
| pnpm       | `9` (CI)                                         | `9.15.9`                                   | Installed to `~/.local/bin/pnpm`; `packageManager` field missing |
| TypeScript | `^5.3.3`                                         | `5.9.3`                                    | Solution-style `tsconfig.json` (`files: []`)                     |
| PostgreSQL | `postgres:15-alpine` (`docker-compose.yml`)      | `postgres:15-alpine` (healthy on `:5432`)  | 4 Prisma migrations applied                                      |
| Redis      | `redis:7-alpine` (`docker-compose.yml`)          | `redis:7-alpine` (healthy on `:6379`)      | Connected via `ioredis` `4.28.5`                                 |
| Prisma     | `^4.16.2`                                        | `4.16.2`                                   | Requires `DATABASE_URL` in env or `apps/api/.env`                |
| Fastify    | `^4.26.2` (`apps/api/package.json`)              | `4.20.0` (pinned by root `pnpm.overrides`) | Starts on `:3001`; `/health`, `/ready`, `/live` pass             |
| Vite       | `^8.0.10` (`apps/web/package.json`)              | `4.5.2` (pinned by root `pnpm.overrides`)  | Starts on `:5173`; production build succeeds                     |
| Vitest     | `^1.3.1` (`web`/`ui`), `0.34.6` (`api`/`shared`) | `0.34.6` (pinned by root `pnpm.overrides`) | `apps/web/package-lock.json` is stale/unneeded                   |

## 2. Monorepo Workspace Layout

- `apps/api` (`@interrupt-iq/api`): Fastify REST API, Prisma ORM, Redis cache/rate limiter, domain modules.
- `apps/web` (`@interrupt-iq/web`): React 19 + Vite + Tailwind CSS v4 + Recharts + Framer Motion SPA.
- `packages/shared` (`@interrupt-iq/shared`): Shared types and Focus Report v0 pure engine (`focus-state.ts`, `policy.ts`, `metrics.ts`, `simulator.ts`, `calibration.ts`).
- `packages/embedding-engine` (`@interrupt-iq/embedding-engine`): Embedding interface, in-memory/Redis cache wrapper, deterministic hash-vector fallback generator.
- `packages/ai-core` (`@interrupt-iq/ai-core`): Minimal heuristic rule function (`evaluateHeuristics`) + legacy unreferenced Python FastAPI prototype (`packages/ai-core/python/`).
- `packages/ui` (`@interrupt-iq/ui`): Stub package (`src/index.tsx`) not used by `apps/web`.

## 3. Quality Check Baseline

| Check     | Command                                                                    | Exit | Result                                                                                                                                                                                      |
| --------- | -------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install   | `pnpm install --frozen-lockfile`                                           | `0`  | 468 packages installed cleanly                                                                                                                                                              |
| Typecheck | `pnpm exec tsc --noEmit` / `tsc -b --noEmit`                               | `0`  | Passes; note `tsc --noEmit` on `files: []` checks 0 files without `-b`                                                                                                                      |
| Lint      | `pnpm run lint`                                                            | `0`  | **False pass**: 0 packages define a `lint` script; no `.eslintrc*` exists                                                                                                                   |
| Format    | `pnpm exec prettier --check "apps/**/*.{ts,tsx}" "packages/**/*.{ts,tsx}"` | `1`  | 69 files have formatting drift                                                                                                                                                              |
| Build     | `pnpm run build`                                                           | `0`  | All 6 packages/apps build; `apps/web` emits >500 kB chunk warning (`757.31 kB`)                                                                                                             |
| Tests     | `pnpm run test`                                                            | `1`  | `shared`: 10/10 passed; `web`: 1/1 passed; `api`: 106 passed, **1 failed** (`rate-limit.test.ts` #5), **55 skipped** (`it.skipIf(!userId)` bug); `ai-core`/`embedding-engine`/`ui`: 0 tests |
| Prisma    | `prisma validate` & `prisma migrate status`                                | `0`  | Schema valid; all 4 migrations applied                                                                                                                                                      |
| Compose   | `docker compose config -q`                                                 | `0`  | Valid (warns on obsolete `version: '3.8'`)                                                                                                                                                  |

## 4. Verification of the 15 Preliminary Concerns

| #   | Concern                                                 | Classification          | Evidence                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | OAuth state validation incomplete                       | **CONFIRMED**           | `apps/api/src/modules/integrations/integrations.routes.ts:34-54` — unsigned base64 JSON `{ userId, nonce: Date.now() }`, no HMAC/nonce store verification.                                                                                       |
| 2   | Settings displays auth tokens                           | **CONFIRMED**           | `apps/web/src/pages/SettingsPage.tsx:41-47` — renders raw JWT `token` prop directly in DOM.                                                                                                                                                      |
| 3   | Frontend has prefilled demo credentials                 | **CONFIRMED**           | `apps/web/src/App.tsx:35-37` (`operator@interrupt-iq.com` / `Password123!`) and `apps/web/src/hooks/useRealtimeData.ts:75-76`.                                                                                                                   |
| 4   | Slack webhook normalizes/logs without persisting        | **CONFIRMED**           | `apps/api/src/modules/integrations/integrations.routes.ts:116-132` — calls `normalizeSlackMessage`, logs summary, discards without DB write or decision pipeline trigger.                                                                        |
| 5   | Focus metrics count overnight as protected time         | **CONFIRMED**           | `packages/shared/src/focus-report/metrics.ts:152-160` — raw `(deliveredTimestamps[i] - deliveredTimestamps[i-1])` includes overnight/weekend gaps.                                                                                               |
| 6   | Empty datasets generate misleading metrics              | **CONFIRMED**           | `packages/shared/src/focus-report/metrics.ts:135-148` — returns `480` min (`records.length === 0`) and `240`/`480` min (`deliveredTimestamps.length <= 1`).                                                                                      |
| 7   | AI providers silently return mock evaluations           | **CONFIRMED**           | `apps/api/src/modules/critic/critic.providers.ts:76-159` — `OpenAIProvider` and `OllamaProvider` catch errors/missing keys and return `MockProvider`.                                                                                            |
| 8   | API URLs hardcoded to localhost                         | **CONFIRMED**           | `apps/web/src/App.tsx:25`, `apps/web/src/hooks/useRealtimeData.ts:4`, `apps/web/src/pages/FocusReportPage.tsx:16` (`http://localhost:3001/api/v1`).                                                                                              |
| 9   | `App.tsx` has excessive responsibilities                | **CONFIRMED**           | `apps/web/src/App.tsx` (727 lines) mixes auth, data syncing, simulator state, form handling, and routing.                                                                                                                                        |
| 10  | Settings displays hardcoded connection health           | **CONFIRMED**           | `apps/web/src/pages/SettingsPage.tsx:33-39` ("Connected") and `apps/web/src/components/Header.tsx:50-54` ("Host: Online").                                                                                                                       |
| 11  | Review sampling selects only first 20 delayed decisions | **CONFIRMED**           | `packages/shared/src/focus-report/simulator.ts:78` — `delayedDecisions.slice(0, 20)`.                                                                                                                                                            |
| 12  | Root dependency overrides conflict with workspaces      | **CONFIRMED**           | `package.json:27-35` pins `vite: 4.5.2`, `vitest: 0.34.6`, `fastify: 4.20.0`, `tsx: 3.14.0` against newer versions in `apps/web` and `apps/api`.                                                                                                 |
| 13  | Docs contain machine-specific file paths                | **CONFIRMED**           | `README.md:98-102` links to `file:///d:/interuptiq/docs/...`.                                                                                                                                                                                    |
| 14  | CI uses `prisma db push` instead of migrations          | **CONFIRMED**           | `.github/workflows/ci.yml:45` runs `pnpm --filter api exec prisma db push` instead of `prisma migrate deploy`.                                                                                                                                   |
| 15  | Raw and derived integration data retention inconsistent | **PARTIALLY CONFIRMED** | `slack.normalizer.ts` and `google.normalizer.ts` discard raw text/titles, and `integrations.repository.ts` stores derived metadata, but `Event.payload` (`Json?`) remains nullable in schema and `slack/events` webhook does not persist at all. |
