# Foundation Recovery Report (Phase 0, Step 2)

**Date:** 2026-12-31  
**Branch:** `chore/project-recovery` (baseline `21c5a3d`)

## 1. Problems Fixed & Root Causes

| Area                         | Root Cause                                                                                                                                                                                                                          | Fix Implemented                                                                                                                                                                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **55 Skipped API Tests**     | `it.skipIf(!userId)` / `it.skipIf(!dbAvailable)` evaluated at Vitest collection time before `beforeAll` ran.                                                                                                                        | Replaced with `requireTestDatabase(app.prisma)` in `beforeAll` and standard `it(...)` blocks across 9 integration test files; added `interrupt_iq_test` DB isolation and `assertSafeTestDatabase()` guard in `apps/api/test/test-db.ts`. |
| **Redis Rate-Limit Failure** | `apps/api/test/rate-limit.test.ts` reused default `127.0.0.1` keys in real Redis across tests without cleanup, causing test #5 to receive `429` instead of `404`.                                                                   | Added targeted `beforeEach` cleanup of test-owned `rl:*` keys in Redis and gave test #5 an isolated IP with `80ms` window / `120ms` wait. Passed 10/10 consecutive runs.                                                                 |
| **No-Op ESLint**             | Root `pnpm run lint` exited `0` because zero packages defined a `lint` script and no ESLint config existed.                                                                                                                         | Added `.eslintrc.cjs`, `.eslintignore`, `@typescript-eslint/*`, `eslint-plugin-react*`, workspace `lint` scripts, and fixed 9 ESLint errors (`no-var-requires` and `react/no-unescaped-entities`).                                       |
| **Typecheck & Formatting**   | Root `tsc --noEmit` on `files: []` checked 0 files; 69 files had Prettier drift.                                                                                                                                                    | Added `.prettierignore`, `format:check`, and `typecheck` (`pnpm --filter "*" typecheck`), and formatted tracked files.                                                                                                                   |
| **Docker API Packaging**     | `apps/api/Dockerfile` omitted `packages/shared/dist` and `packages/ai-core/dist`, lacked `prisma` in runner, and `docker-compose.yml` ran `NODE_ENV=development` (requiring dev-only `pino-pretty`) with obsolete `version: '3.8'`. | Multi-stage `apps/api/Dockerfile` & `apps/web/Dockerfile` aligned to `node:20-alpine`, `pnpm@9.15.9`, non-root `USER node`, `HEALTHCHECK`, and `NODE_ENV=production` + `prisma migrate deploy` in `docker-compose.yml`.                  |
| **CI Pipeline**              | `.github/workflows/ci.yml` lacked Redis, used `prisma db push`, ran no-op `lint`, and had no coverage/Docker checks.                                                                                                                | Rebuilt `ci.yml` with `postgres:15-alpine` + `redis:7-alpine`, `prisma validate/generate/migrate deploy`, `format:check`, `lint`, `typecheck`, `build`, `test:coverage`, artifact upload, and `docker build` jobs.                       |
| **Portable Docs**            | `README.md` linked to `file:///d:/interuptiq/docs/...`.                                                                                                                                                                             | Updated `README.md` and `docs/SETUP.md` with portable relative links and accurate Node 20 / pnpm 9 / test / Docker instructions.                                                                                                         |

## 2. Dependency & Runtime Alignment

- **Node.js:** Standardized on **Node 20 LTS** in `.nvmrc`, CI (`node-version: 20`), and Docker (`node:20-alpine`), with `engines.node >= 20.0.0` in root `package.json` (compatible with local Node `v24.13.0`).
- **pnpm:** Pinned `"packageManager": "pnpm@9.15.9"` in `package.json` and CI.
- **Workspace Alignment:** Removed stale `apps/web/package-lock.json`; aligned `apps/web/package.json` (`vite: ^4.5.2`, `vitest: 0.34.6`) and `packages/ui/package.json` (`vitest: 0.34.6`) to match resolved lockfile versions.
- **Added DevDependencies (root):** `@typescript-eslint/parser@^6.21.0`, `@typescript-eslint/eslint-plugin@^6.21.0`, `eslint-plugin-react@^7.34.0`, `eslint-plugin-react-hooks@^4.6.0`, `@vitest/coverage-v8@0.34.6`.

## 3. Before & After Test & Coverage Results

| Metric                              | Before (Phase 0 Step 1)          | After (Phase 0 Step 2)                                                                                  |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `packages/shared` tests             | 10 passed, 0 failed, 0 skipped   | 10 passed, 0 failed, 0 skipped (`72.13%` stmts, `81.25%` branch, `88.88%` funcs, `72.13%` lines)        |
| `apps/api` tests                    | 106 passed, 1 failed, 55 skipped | **162 passed, 0 failed, 0 skipped** (`83.21%` stmts, `73.52%` branch, `83.41%` funcs, `83.21%` lines)   |
| `apps/web` tests                    | 1 passed, 0 failed, 0 skipped    | 1 passed, 0 failed, 0 skipped (`0%` coverage — `App.test.tsx` mocks axios without rendering components) |
| `ai-core`, `embedding-engine`, `ui` | 0 tests (`--passWithNoTests`)    | 0 tests (`--passWithNoTests` — untested)                                                                |
| `rate-limit.test.ts` (10x)          | Flaky (failed on #5)             | **10/10 runs passed (36/36 each)**                                                                      |

## 4. Docker Verification Evidence

- `docker compose up -d --build` built `interruptiq-api` and `interruptiq-web` cleanly.
- All 4 containers (`interrupt-iq-postgres`, `interrupt-iq-redis`, `interrupt-iq-api`, `interrupt-iq-web`) running and healthy.
- Verified `GET /health` (`200`, `db: connected`), `GET /ready` (`200`), `GET /live` (`200`), `GET http://localhost:80/` (`200`), and `docker compose restart api`.

## 5. Remaining Technical Debt (Deferred to Subsequent Phases)

- Security hardening: OAuth `state` HMAC signing, `IntegrationConnection` token encryption at rest, strict production `JWT_SECRET` enforcement, removing raw JWT display in `SettingsPage.tsx` and prefilled credentials in `App.tsx`.
- Product/AI/Analytics fixes: Focus Report empty-dataset/overnight-gap/timezone/sampling fixes, real-time Slack webhook persistence, replacing silent mock fallbacks in `CriticService` and `EmbeddingGenerator`.
- Test gaps: `packages/ai-core`, `packages/embedding-engine`, `packages/ui` have 0 tests; `apps/web` has 0% component coverage.
