# Phase 7: Live Provider Verification & Production Reliability Report

## Executive Summary

- **Live Provider Verification Status:** `BLOCKED ON EXTERNAL CREDENTIALS` (Slack, Google Calendar, and GitHub live provider credentials are not configured in the local `.env` environment).
- **Automated & Container Stack Verification:** `PASSED` (all unit, integration, coverage, Playwright E2E, `@axe-core/playwright` accessibility, and 6-container Docker Compose health checks passed).

---

## 1. Local Credential Availability Check

Checked `.env` presence without logging or exposing secret values:

| Provider                 | Required Local Configuration                                                     | Local Status   |
| :----------------------- | :------------------------------------------------------------------------------- | :------------- |
| **Slack**                | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET`                 | Not configured |
| **Google Calendar**      | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                       | Not configured |
| **Gmail (Metadata)**     | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (with `gmail.metadata` scope enabled) | Not configured |
| **Linear**               | `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET`                                       | Not configured |
| **GitHub Notifications** | User-supplied Classic PAT (`notifications` scope) entered in `/app/integrations` | Not supplied   |

### How to Configure Locally for Live Verification

1. **Slack & Google Calendar:** Set `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` in your local `.env` (never commit `.env` or share secrets in chat).
2. **GitHub:** Register or sign in at `http://localhost/app/integrations` and paste a GitHub Classic Personal Access Token with the `notifications` scope into the password-masked connection form.
3. **Run Live Verification:** Restart `api` and `worker` (`docker compose up -d`), connect each provider, trigger **Sync Now**, and verify `/app/inbox`, `/app/focus`, `/app/insights`, `/app/replay`, `GET /api/v1/users/me/export`, and `DELETE /api/v1/users/me`.

---

## 2. Distinction: Fixture-Verified vs. Live-Verified

- **Verified via Isolated Provider Fixtures & Real Postgres/Redis/Mailpit/Docker:**
  - OAuth state/PKCE lifecycle, encrypted token storage (`v1:...`), Slack webhook HMAC-SHA256 verification & `authorizations`/`authed_users` visibility isolation, Google `syncToken` + `410 Gone` recovery, Gmail `gmail.metadata` OAuth scope enforcement + `historyId` / `404` recovery, Linear `read` OAuth + GraphQL notifications/assigned-issues sync + `429` recovery, GitHub Classic PAT validation, `If-Modified-Since` / `304`, `X-Poll-Interval`, `Retry-After` rate limiting, thread deduplication, Attention Engine v0.2 rules, Focus Reports, Unified Inbox & Developer Queue, data export, and account deletion.
- **Pending Live External Provider Verification:**
  - End-to-end OAuth handshake and live API responses against real Slack workspaces, Google Calendar accounts, Gmail accounts, Linear workspaces, and GitHub user accounts.

---

## 3. Dependency Security Audit Remediation

- **Upgraded:** `recharts` to `^3.11.3` (eliminated `es-toolkit <1.53.1` high advisory).
- **Current `pnpm audit --prod`:** `0 critical`, `2 high`, `6 moderate`, `3 low`.
- **Remaining High Advisories (Documented):**
  1. `source-map-js >=1.0.0 <1.2.2` (`apps/web > @tailwindcss/vite > postcss > source-map-js@1.2.1`): Build-time CSS tooling only; not executed in the production nginx/browser runtime.
  2. `zod <4.6.6` (`apps/api > zod@3.25.76`): Upgrading to Zod v4 is a major breaking rewrite across all Fastify/DTO schemas; scheduled as a dedicated future checkpoint rather than a forced upgrade.

---

## 4. Production Readiness Review

- **Environment Validation:** `validateEnv()` (`apps/api/src/config/env.ts`) blocks production startup on missing or default `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL`, `REDIS_URL`, `ALLOWED_ORIGINS`, `ALLOW_MOCK_INTEGRATIONS=true`, or missing `SMTP_HOST`/`SMTP_FROM`.
- **Database Migrations:** Prisma migrations apply via `prisma migrate deploy` on container startup; schema and migration status verified.
- **Worker Reliability:** `interrupt-iq-worker` publishes `interruptiq:worker:heartbeat` to Redis, handles `SIGTERM`/`SIGINT` gracefully, respects `X-Poll-Interval`, and skips paused/disconnected/deleted accounts.
- **Health Checks:** Verified live responses from `GET /health` (`{"status":"healthy","db":"connected"}`), `GET /ready`, `GET /live`, `GET http://localhost:80/`, and `GET http://localhost:8025/`.
- **Backup & Recovery:** Documented in `docs/DEPLOYMENT.md` (`pg_dump` / `pg_restore` and `TOKEN_ENCRYPTION_KEY` / `TOKEN_ENCRYPTION_PREVIOUS_KEYS` rotation).
