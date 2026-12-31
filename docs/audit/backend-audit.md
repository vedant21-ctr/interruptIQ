# Backend Architecture Audit

**Scope:** `apps/api` (Fastify v4, Prisma v4.16.2, PostgreSQL, Redis)

## 1. Request Lifecycle & Infrastructure

- **Entry & App Setup (`src/index.ts`, `src/app.ts`):** Registers `errorHandler`, `observabilityPlugin`, `rateLimitPlugin`, `cors`, `helmet` (CSP disabled for Swagger UI), `prismaPlugin`, Swagger UI (`/documentation`), health probes (`/health`, `/ready`, `/live`), and 12 module prefixes under `/api/v1`.
- **Rate Limiting (`src/plugins/rate-limit.ts`):** Boundary-aware route prefix matching (`matchesRoutePrefix`), Redis atomic Lua script with `BoundedMemoryStore` fallback. Properly handles `RATE_LIMIT_ENABLED` and `TRUST_PROXY`.
- **Caching (`src/services/cache.service.ts`):** `ioredis` client with graceful fallback when Redis is unavailable.

## 2. Module-by-Module Status

| Module         | Status                  | Findings                                                                                                                                                                                                                    |
| -------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`         | Working                 | JWT (`1d` expiry) + `bcryptjs` (10 rounds). `authenticate` middleware queries DB per request (`user.findUnique`) to check `deletedAt`. Fallback `JWT_SECRET` has an insecure default in `env.ts:13`.                        |
| `users`        | Working                 | `GET /me` and `PATCH /me` with Zod validation and Swagger schemas.                                                                                                                                                          |
| `workspace`    | **Skeleton**            | `workspace.routes.ts` is 5 lines (`// Workspace routes skeleton`); `Workspace` table is unused in event creation.                                                                                                           |
| `analytics`    | **Skeleton**            | `analytics.routes.ts` is 5 lines (`// Analytics routes skeleton`); `AnalyticsRollup` table is unused.                                                                                                                       |
| `context`      | Working                 | Append-only `ContextSnapshot` history; `PATCH /current` merges fields with latest snapshot.                                                                                                                                 |
| `events`       | Working                 | Paginated CRUD, search, category/source/priority filtering.                                                                                                                                                                 |
| `decision`     | Working (Deterministic) | `PriorityCalculator` + `RuleEngine` + `ExplanationGenerator`. Defaults to `IMMEDIATE` with `confidence: 1.0` when no rules match. `DecisionExplanation` attribution weights are static/placeholder rather than ML-computed. |
| `feedback`     | Working                 | Records `ACCEPTED`, `OVERRIDDEN`, `DISMISSED`, `RESTORED`, `CUSTOM` and computes override rate.                                                                                                                             |
| `memory`       | Working                 | Stores `MemoryEpisode` with `embedding: Float[]` (Postgres array, not `pgvector`).                                                                                                                                          |
| `retrieval`    | Working (In-Memory)     | `SemanticRetrievalService` loads candidates and ranks/paginates **in memory** (`items.slice(skip, skip + limit)`), which will not scale to large episode counts.                                                            |
| `critic`       | Working (Mock-Default)  | Builds prompt from episode + similar episodes, calls `MockProvider` / `OpenAIProvider` / `OllamaProvider`, persists `CriticEvaluation`.                                                                                     |
| `integrations` | Partial                 | OAuth URL/callback/pause/resume/disconnect + 14-day historical sync for Slack & Google Calendar. See `integration-audit.md`.                                                                                                |
| `focus-report` | Working (v0)            | `generate`, `reviews`, `evaluation-summary`, `calibration-analysis`. Hardcodes `workingHours: 09:00-18:00 UTC` and empty `vipUserIds`/`vipSenders` instead of reading user preferences.                                     |

## 3. Security, Data Isolation & Reliability Gaps

- **Default `JWT_SECRET`:** `env.ts:13` defaults to `'supersecret-interrupt-iq-key-change-in-prod'` even in `NODE_ENV=production`.
- **OAuth Tokens Stored in Plaintext:** `IntegrationConnection.accessToken` and `refreshToken` are stored unencrypted in PostgreSQL (`schema.prisma:290-291`).
- **OAuth Callback CSRF:** `integrations.routes.ts:41-54` decodes base64 `state` without HMAC signature or server-side nonce validation, allowing an attacker to forge `userId` in `state`.
- **Webhook Attribution:** `POST /integrations/slack/events` (`integrations.routes.ts:119`) hardcodes `'system-slack-user'` and skips signature verification if `SLACK_SIGNING_SECRET` is unset.
- **Deduplication Performance:** `IntegrationsRepository.createNormalizedEvent` (`integrations.repository.ts:117-128`) queries JSON path `metadata.providerEventId` without a GIN/expression index, causing sequential scans as `Event` grows.
