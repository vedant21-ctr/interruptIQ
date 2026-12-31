# Technical Debt & Prioritized Engineering Backlog

Priorities: **P0** (blocks reliable/safe operation), **P1** (required for core product), **P2** (important improvement), **P3** (future enhancement).

---

## P0 — Blocks Reliable or Safe Operation

### 1. Fix `it.skipIf(!userId)` Collection-Time Bug & Redis Isolation in API Tests

- **Problem:** 55 DB integration tests are permanently skipped because `userId` is empty at Vitest collection time; `rate-limit.test.ts` #5 fails (`429`) due to shared Redis state.
- **Evidence:** `apps/api/test/{auth,context,events,decision,feedback,memory,retrieval,embedding,critic}.test.ts`, `apps/api/test/rate-limit.test.ts:351`.
- **Affected files:** `apps/api/test/*.test.ts`, `apps/api/vitest.config.ts`.
- **Impact:** Core API regressions go undetected in CI and local runs.
- **Recommended solution:** Gate DB suites with a synchronous/top-level probe or runtime check inside `it`, flush test Redis keys in `beforeEach`, and use a dedicated `interrupt_iq_test` database.
- **Complexity:** M | **Dependencies:** Local/CI Postgres & Redis.
- **Acceptance criteria:** All 55 skipped tests execute against Postgres; `pnpm --filter @interrupt-iq/api test` passes 100% deterministically.
- **Required tests:** Full `apps/api` Vitest suite with Postgres + Redis enabled.

### 2. Secure OAuth State CSRF Validation & Token Encryption at Rest

- **Problem:** OAuth `callback` accepts unsigned base64 `state` (`{ userId, nonce }`), and `IntegrationConnection` stores `accessToken`/`refreshToken` in plaintext.
- **Evidence:** `apps/api/src/modules/integrations/integrations.routes.ts:34-54`, `apps/api/prisma/schema.prisma:290-291`.
- **Affected files:** `integrations.routes.ts`, `integrations.repository.ts`, `env.ts`.
- **Impact:** Account-linking CSRF vulnerability and plaintext OAuth token exposure on DB compromise.
- **Recommended solution:** Sign/verify `state` with HMAC-SHA256 + short-lived Redis nonce; encrypt OAuth tokens with AES-256-GCM using a key from `env`.
- **Complexity:** M | **Dependencies:** Redis, `TOKEN_ENCRYPTION_KEY` env var.
- **Acceptance criteria:** Tampered/replayed `state` returns `400`/`401`; DB rows store encrypted ciphertext.
- **Required tests:** Unit & integration tests for state tampering, expiry, and token encrypt/decrypt round-trip.

### 3. Enforce Non-Default `JWT_SECRET` in Production & Remove Token Exposure in UI

- **Problem:** `env.ts:13` falls back to a hardcoded `JWT_SECRET`; `SettingsPage.tsx:45` renders raw JWT in DOM; `App.tsx:35-37` prefills demo credentials.
- **Evidence:** `apps/api/src/config/env.ts:13`, `apps/web/src/pages/SettingsPage.tsx:41-47`, `apps/web/src/App.tsx:35-37`.
- **Affected files:** `apps/api/src/config/env.ts`, `apps/web/src/pages/SettingsPage.tsx`, `apps/web/src/App.tsx`.
- **Impact:** Forged JWTs in misconfigured prod deployments and XSS/shoulder-surfing token leakage.
- **Recommended solution:** Fail startup if `NODE_ENV=production` and `JWT_SECRET` is unset/default; remove raw token display from Settings; remove prefilled credentials (or gate behind explicit dev demo button).
- **Complexity:** S | **Dependencies:** None.
- **Acceptance criteria:** Prod boot fails without `JWT_SECRET`; Settings never renders `token`; login inputs start empty.
- **Required tests:** `env.ts` validation test; `SettingsPage` render test asserting token absence.

### 4. Fix `apps/api/Dockerfile` Missing Workspace Builds

- **Problem:** `apps/api/Dockerfile` does not build or copy `packages/shared/dist` and `packages/ai-core/dist`.
- **Evidence:** `apps/api/Dockerfile:8-19`.
- **Affected files:** `apps/api/Dockerfile`.
- **Impact:** Containerized API fails to start.
- **Recommended solution:** Build `packages/shared`, `packages/ai-core`, `packages/embedding-engine` before `apps/api` and copy their `dist/` folders into runner.
- **Complexity:** S | **Dependencies:** Docker.
- **Acceptance criteria:** `docker build -f apps/api/Dockerfile .` succeeds and container responds on `/live`.
- **Required tests:** Docker build + container smoke test in CI.

---

## P1 — Required for Core Product Functionality

### 5. Persist & Route Real-Time Slack Webhook Events

- **Problem:** `POST /integrations/slack/events` normalizes and logs messages but discards them without DB persistence or decision evaluation; skips signature check if `SLACK_SIGNING_SECRET` is unset.
- **Evidence:** `apps/api/src/modules/integrations/integrations.routes.ts:95-133`.
- **Affected files:** `integrations.routes.ts`, `integrations.repository.ts`, `decision.service.ts`.
- **Impact:** Real-time Slack interruptions never reach Focus Report or Decision pipeline.
- **Recommended solution:** Require `SLACK_SIGNING_SECRET` (except explicit test mode), map Slack team/user to `userId` via `IntegrationConnection`, persist normalized `Event` idempotently, and trigger shadow/decision evaluation.
- **Complexity:** M | **Dependencies:** Backlog #2.
- **Acceptance criteria:** Signed Slack event webhook creates deduplicated `Event` and updates Focus Report/Decision state.
- **Required tests:** Webhook signature, replay, user mapping, and persistence integration tests.

### 6. Fix Focus Report Metrics (Empty Datasets, Overnight Gaps, Timezone, Sampling)

- **Problem:** Empty/single-event datasets return `480`/`240` min; gap calculation counts overnight/weekend hours; `inferFocusState` ignores `workingHours.tz`; `simulator.ts` takes only `slice(0, 20)`.
- **Evidence:** `packages/shared/src/focus-report/metrics.ts:134-173`, `focus-state.ts:77`, `simulator.ts:78`.
- **Affected files:** `packages/shared/src/focus-report/{metrics,focus-state,simulator}.ts`, `apps/api/src/modules/focus-report/focus-report.service.ts`.
- **Impact:** Misleading focus metrics and biased review sampling.
- **Recommended solution:** Return `0` / `null` with `insufficientData` flag on empty/single datasets; clip gaps to working hours in user's IANA timezone; implement stratified/random sampling across days/outcomes.
- **Complexity:** M | **Dependencies:** User settings persistence.
- **Acceptance criteria:** Empty dataset returns `0` protected/fragmentation minutes; overnight gaps excluded; timezone-aware working hours verified.
- **Required tests:** Deterministic unit tests in `packages/shared/test/focus-report.test.ts`.

### 7. Replace Silent Mock Fallbacks in Critic & Embedding Engine

- **Problem:** `OpenAIProvider`/`OllamaProvider` silently return `MockProvider`; `EmbeddingGenerator` silently returns word-hash vectors while reporting `bge-small-en-v1.5-local`.
- **Evidence:** `apps/api/src/modules/critic/critic.providers.ts:76-162`, `packages/embedding-engine/src/generator.ts:4-45`.
- **Affected files:** `critic.providers.ts`, `critic.service.ts`, `packages/embedding-engine/src/generator.ts`.
- **Impact:** Users and downstream analytics cannot distinguish real AI evaluations/embeddings from mocks.
- **Recommended solution:** Surface explicit `isMock` / `providerUsed` metadata or fail fast when non-mock provider is requested without credentials; label hash-vector version honestly (`hash-shingle-384-v1`) until ONNX/Transformers model is bundled.
- **Complexity:** M | **Dependencies:** None.
- **Acceptance criteria:** Explicit error or `providerUsed: 'mock'` flag; accurate embedding version string.
- **Required tests:** Unit tests for provider failure handling and embedding metadata.

### 8. Fix CI Lint, Typecheck (`tsc -b`), Migrations, and Redis Service

- **Problem:** `pnpm run lint` is a no-op; `tsc --noEmit` checks 0 files; CI uses `prisma db push` and lacks Redis.
- **Evidence:** `.github/workflows/ci.yml:24-61`, `package.json:7-9`.
- **Affected files:** `.github/workflows/ci.yml`, `package.json`, `.eslintrc.cjs` (new), `apps/*/package.json`, `packages/*/package.json`.
- **Impact:** Lint/type/migration regressions pass CI unnoticed.
- **Recommended solution:** Add ESLint config + `lint` scripts; use `tsc -b --noEmit`; switch CI to `prisma migrate deploy`; add Redis service container.
- **Complexity:** M | **Dependencies:** Backlog #1.
- **Acceptance criteria:** CI fails on lint errors, type errors, or broken migrations.
- **Required tests:** CI workflow execution on PR.

---

## P2 — Important Product Improvement

### 9. Refactor `apps/web/src/App.tsx`, Externalize `API_BASE`, and Fix Responsive Nav

- **Problem:** 727-line `App.tsx` mixes all concerns; `localhost:3001` hardcoded in 3 files; 8-tab `<nav>` overflows on mobile/tablet; `useRealtimeData.ts` duplicates logic.
- **Evidence:** `apps/web/src/App.tsx`, `apps/web/src/components/Header.tsx`, `apps/web/src/pages/FocusReportPage.tsx:16`.
- **Affected files:** `apps/web/src/**/*`.
- **Impact:** Poor mobile usability, impossible non-localhost deployment, high maintenance cost.
- **Recommended solution:** Extract `src/lib/api.ts` using `import.meta.env.VITE_API_BASE_URL`, adopt router/state store, remove dead hooks, add responsive mobile nav and lazy-loaded routes.
- **Complexity:** L | **Dependencies:** None.
- **Acceptance criteria:** Zero hardcoded `localhost`; clean layout at `360x800` through `1440x900`; chunk size <500 kB.
- **Required tests:** Vitest + React Testing Library + Playwright viewport tests.

### 10. Resolve Root `pnpm.overrides` Conflicts & Remove Stale `apps/web/package-lock.json`

- **Problem:** Root `pnpm.overrides` pins `vite: 4.5.2` and `vitest: 0.34.6` while `apps/web` declares `vite: ^8.0.10` and `vitest: ^1.3.1`; stale `package-lock.json` exists in `apps/web`.
- **Evidence:** `package.json:27-35`, `apps/web/package.json:25-32`, `apps/web/package-lock.json`.
- **Affected files:** `package.json`, `apps/web/package.json`, `pnpm-lock.yaml`.
- **Impact:** Version mismatch confusion and potential plugin incompatibilities.
- **Recommended solution:** Align `vite`/`vitest`/`fastify`/`tsx` versions across root and workspaces, remove `apps/web/package-lock.json`, regenerate `pnpm-lock.yaml`.
- **Complexity:** S | **Dependencies:** None.
- **Acceptance criteria:** Clean `pnpm install` with no conflicting overrides.
- **Required tests:** Full build + test run.

### 11. Expose Integrations, Calibration, and Profile UI in `apps/web`

- **Problem:** Backend endpoints for `/integrations/*`, `/focus-report/evaluation-summary`, `/focus-report/calibration-analysis`, and `/users/me` have no UI.
- **Evidence:** `apps/web/src/pages/SettingsPage.tsx`, `apps/web/src/pages/FocusReportPage.tsx`.
- **Affected files:** `apps/web/src/pages/*`.
- **Impact:** Users cannot connect Slack/Google or view calibration insights from the UI.
- **Recommended solution:** Build Integrations management in Settings, real API health indicator, and Calibration/Evaluation tabs in Focus Report.
- **Complexity:** L | **Dependencies:** Backlog #2, #9.
- **Acceptance criteria:** Full OAuth connect/pause/disconnect and calibration viewing in UI.
- **Required tests:** Component + E2E tests.

---

## P3 — Future Enhancement

### 12. Implement `workspace` and `analytics` Modules + `pgvector` Semantic Search

- **Problem:** `workspace.routes.ts` and `analytics.routes.ts` are empty skeletons; `SemanticRetrievalService` ranks in-memory over `Float[]`.
- **Evidence:** `apps/api/src/modules/{workspace,analytics}/*.routes.ts`, `apps/api/src/modules/retrieval/semantic-retrieval.service.ts`.
- **Affected files:** `apps/api/src/modules/{workspace,analytics,retrieval}/*`, `prisma/schema.prisma`.
- **Impact:** Multi-workspace isolation, rollups, and scalable semantic search are unavailable.
- **Recommended solution:** Implement workspace CRUD/scoping, scheduled `AnalyticsRollup` aggregation, and `pgvector` similarity queries.
- **Complexity:** L | **Dependencies:** Phase 1 stabilization.
- **Acceptance criteria:** Workspace-scoped queries and sub-50ms vector retrieval on 10k+ episodes.
- **Required tests:** Integration and query performance tests.
