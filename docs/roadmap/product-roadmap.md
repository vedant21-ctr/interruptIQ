# InterruptIQ — Product & Engineering Roadmap

## Phase 0 (Current): Baseline, Recovery & Stabilization

- **Step 1 (Complete):** Repository inspection, environment recovery (`pnpm`, Docker Postgres/Redis, Prisma migrations), full quality check baseline, and 8-document audit.
- **Step 2 (Complete):** Foundation recovery — `.nvmrc` (Node 20 LTS), `packageManager` (`pnpm@9.15.9`), recovered all 55 skipped API DB tests on isolated `interrupt_iq_test`, fixed Redis rate-limit test isolation (10/10 passes), added real ESLint + Prettier + `typecheck` + `@vitest/coverage-v8`, repaired `apps/api/Dockerfile` & `apps/web/Dockerfile` & `docker-compose.yml`, rebuilt `.github/workflows/ci.yml`, and replaced machine-specific `README.md` links.
- **Step 3 (Next):** Execute remaining **P0/P1** security & product-correctness fixes — OAuth state CSRF signing & token encryption, strict prod `JWT_SECRET`, remove raw token from `SettingsPage.tsx`, Focus Report metrics/timezone/sampling fixes, and real-time Slack webhook persistence.

## Phase 1: Authentication, Security, Privacy & Core Reliability

- **Security & Privacy Hardening (Complete):** Strict production `validateEnv()`, DB-backed `Session` + Redis revocation + `HttpOnly` cookies, single-use Redis OAuth `state` + PKCE (`S256`) + session cookie binding, AES-256-GCM token encryption + key rotation + idempotent migration, `MemoryService` cross-user oracle fix, raw-body bidirectional Slack webhook verification, `privacyPreferences` API & UI, and frontend token/prefill removal.
- **Remaining Phase 1 Reliability Items:** Focus Report metrics/timezone/sampling fixes, real-time Slack webhook persistence, and replacing silent mock fallbacks in `CriticService` and `EmbeddingGenerator`.

## Phase 2: Attention Intelligence Engine & Focus Analytics

- **Core Engine v2 (Complete):** User attention preferences (`GET/PATCH /focus-report/preferences`), DST-safe IANA timezone & half-open interval engine (`time-model.ts`), focus state precedence v2 (`non_working_hours`, `unknown`), bounded shadow policy presets (`BALANCED`, `DEEP_FOCUS`, `RESPONSIVE`), counterfactual replay & policy comparison (`compare-policies`), deterministic stratified review sampling, extended review verdicts, `UNAVAILABLE` metric states, AI/NLP extension interfaces (`DerivedInterruptionSignals`), and Focus Report UI controls.
- **Next (Phase 3):** Neural embeddings (`pgvector` + ONNX), multilingual NLP urgency/intent classification, notification clustering, real-time Slack/GitHub/Gmail/VS Code integrations, and interactive Attention Replay UI.

## Phase 3: Real Integrations, Event Processing & Ecosystem

- **Real Slack & Google Calendar Pipeline (Complete, Live Verification Pending):** Upgraded to Fastify v5 (`5.12.10`), added `IntegrationConnection` & `Event.providerEventId` deduplication migration, built `IntegrationsPage.tsx` and `FocusReport` `dataAvailability`, implemented BullMQ background worker (`apps/api/src/worker.ts`), completed durable Slack webhook ingestion + `conversations.history` partial-sync recovery, and implemented Google Calendar `syncToken` incremental sync + `410 Gone` recovery.
- **Upcoming:** Live Slack/Google OAuth verification with real credentials, **GitHub**, **Gmail**, **VS Code**, and **Linear** adapters, neural embeddings + multilingual NLP, interactive Attention Replay UI, and natural-language automation policies.

## Phase 4: Frontend Architecture & UI/UX Redesign

- **Authenticated SaaS Application (Complete):** Upgraded to Vite 6 & Vitest 3 (0 critical advisories), added `FocusSession` DB model & `/api/v1/focus-sessions`, refactored `apps/web` to React Router v7 + TanStack Query v5 + Dark/Light design tokens, built `AppShell` + `Cmd/Ctrl+K` Command Palette, and implemented Auth, Onboarding, Overview, Unified Inbox, Focus Workspace, Timeline, Insights, Attention Replay, Policies, Integrations, and Settings & Privacy Center.

## Phase 5: Public Product Website & Account Lifecycle (Complete)

- **Public SaaS Website:** Editorial homepage, `/features`, `/how-it-works`, `/integrations`, `/privacy`, `/security`, `/faq`, SEO (`robots.txt`, `sitemap.xml`, `usePageMeta`), and clean separation from `/app/*`.
- **Full Account Lifecycle:** Transactional email via `MailService` (Mailpit locally, SMTP in prod), SHA-256 single-use email verification & password reset tokens, session revocation, normalized data export, and confirmed account deletion.
- **Phase 6 (Completed, Live Provider Verification Pending):** Real GitHub Notifications integration (`GitHubAdapter` with Classic PAT validation, conditional `If-Modified-Since` / `304` polling, `X-Poll-Interval` respect, `Retry-After` rate-limit handling, thread deduplication), Developer Attention Intelligence rules, Repository Preferences, Unified Inbox Developer Queue, and Nodemailer v11 security upgrade + PR E2E CI pipeline.
- **Phase 7 (Completed — Automated & Reliability Verified, Live Provider Credentials Pending):** Upgraded `recharts` to `^3.11.3` (2 remaining high advisories documented), enabled remote GitHub Actions CI execution on `chore/project-recovery`, verified 6-container health/worker heartbeat/migrations/backup docs (`docs/DEPLOYMENT.md`), and documented local credential setup for live Slack/Google/GitHub verification (`docs/audit/live-provider-verification.md`).
- **Phase 8 & 8.1 (Completed — Hardened ONNX AI, Multilingual NLP & Clustering):** Replaced simulated hash embeddings with pinned CPU ONNX inference (`Xenova/paraphrase-multilingual-MiniLM-L12-v2@2c4055b1-q8`), user/model-scoped cache, bounded queue/timeout handling, Unicode-safe Hindi/Hinglish negation & critical-outage guards, transactional/idempotent clustering with deletion reconciliation, 156-item held-out evaluation benchmark (`docs/architecture/ai-architecture.md`), and honest `pgvector` disclosure.
- **Phase 9 (Completed — Natural-Language Policies & Intelligent Recommendations):** Implemented constrained NL policy compiler & strict validator (`packages/shared/src/focus-report/nl-policy.ts`), read-only historical impact preview (`POST /api/v1/focus-report/nl-policy/preview`), data-backed recommendations (`GET /api/v1/focus-report/recommendations`), explicit confirmation + restore-previous UI in `PoliciesPage.tsx`, and Phase 8.1 follow-up centroid/cache-purge fixes (`docs/architecture/natural-language-policies.md`).
- **Phase 10A (Completed, Live Provider Verification Pending — Real Gmail Integration & Email Attention Intelligence):** Implemented independent `GmailAdapter` (`gmail.metadata` read-only scope, OAuth 2.0 + PKCE, bounded `messages.list` initial sync without `q`, History API `startHistoryId` incremental sync with `404` recovery, `429` backoff), metadata sanitization & thread clustering (`gmail:thread:<threadId>`), Integrations Gmail card & Inbox filter, and comprehensive fixture-based tests (`docs/integrations/gmail-setup.md`, `docs/architecture/gmail-integration.md`).
- **Upcoming:** Live Slack/Google Calendar/GitHub/Gmail verification with real credentials, Zod v3 → v4 major migration, repository-scoped GitHub App webhooks, **VS Code**, and **Linear** adapters.
