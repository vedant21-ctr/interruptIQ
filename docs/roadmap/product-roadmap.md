# InterruptIQ — Product & Engineering Roadmap

## Phase 0 (Current): Baseline, Recovery & Stabilization

- **Step 1 (Complete):** Repository inspection, environment recovery (`pnpm`, Docker Postgres/Redis, Prisma migrations), full quality check baseline, and 8-document audit.
- **Step 2 (Complete):** Foundation recovery — `.nvmrc` (Node 20 LTS), `packageManager` (`pnpm@9.15.9`), recovered all 55 skipped API DB tests on isolated `interrupt_iq_test`, fixed Redis rate-limit test isolation (10/10 passes), added real ESLint + Prettier + `typecheck` + `@vitest/coverage-v8`, repaired `apps/api/Dockerfile` & `apps/web/Dockerfile` & `docker-compose.yml`, rebuilt `.github/workflows/ci.yml`, and replaced machine-specific `README.md` links.
- **Step 3 (Next):** Execute remaining **P0/P1** security & product-correctness fixes — OAuth state CSRF signing & token encryption, strict prod `JWT_SECRET`, remove raw token from `SettingsPage.tsx`, Focus Report metrics/timezone/sampling fixes, and real-time Slack webhook persistence.

## Phase 1: Core Reliability, Analytics Accuracy & CI/CD

- Fix Focus Report metrics (empty datasets, overnight gap clipping, timezone-aware working hours, stratified review sampling).
- Persist and route real-time Slack webhook events into `Event` and shadow evaluation.
- Replace silent mock fallbacks in AI Critic and Embedding Engine with explicit provider status and honest versioning.
- Establish real ESLint + Prettier + `tsc -b` + `prisma migrate deploy` + Redis in CI.
- Refactor `apps/web` (`API_BASE` env config, router, responsive mobile navigation, remove prefilled demo credentials and raw token display).

## Phase 2: Real AI/ML Intelligence & Attention Replay

- Integrate genuine local/cloud semantic embeddings (`pgvector` + ONNX/Transformers.js or API embeddings) and multilingual urgency/intent classification.
- Implement intelligent notification clustering and developer focus state detection.
- Build interactive historical **Attention Replay** timeline and AI-generated Focus Reports with calibration feedback loops.
- Add grounded AI assistant for querying historical episodes and attention patterns.

## Phase 3: Ecosystem Integrations & Personalized Policies

- Productionize Slack & Google Calendar (incremental sync, webhooks, OAuth UI).
- Add **GitHub**, **Gmail**, **VS Code**, **Linear**, **Discord**, and **Microsoft Teams** adapters.
- Support natural-language automation policies and personalized learning from user overrides.

## Phase 4: Production Readiness, Scale & Observability

- Add Playwright E2E, accessibility (`axe`), visual regression, and AI evaluation regression suites.
- Implement OpenTelemetry metrics/tracing, structured error alerting, staging/production CD pipelines, and rollback automation.
