# Production Deployment & Reliability Guide

InterruptIQ is containerized with Docker Compose (`api`, `worker`, `web`, `postgres`, `redis`, and development-only `mailpit`).

## 1. Mandatory Production Environment Variables

`validateEnv()` (`apps/api/src/config/env.ts`) enforces strict startup checks when `NODE_ENV=production`:

- `DATABASE_URL`: Production PostgreSQL connection string.
- `REDIS_URL`: Production Redis connection string (required for sessions, rate limiting, OAuth state, and BullMQ).
- `JWT_SECRET`: High-entropy secret (`>= 32` chars, never a placeholder/default).
- `TOKEN_ENCRYPTION_KEY`: Dedicated 64-hex-character AES-256-GCM key separate from `JWT_SECRET`.
- `TOKEN_ENCRYPTION_PREVIOUS_KEYS`: Optional comma-separated `keyId:hexKey` list for zero-downtime key rotation.
- `ALLOWED_ORIGINS`, `APP_URL`, `WEB_URL`, `FRONTEND_URL`: Trusted HTTPS origins (used for CORS, CSRF checks, and email links).
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_SECURE`: Production transactional SMTP provider (Mailpit is restricted to development/testing).
- `ALLOW_MOCK_INTEGRATIONS`: Must **not** be `true` in production.

## 2. Database Migrations

Apply committed Prisma migrations before starting or rolling application instances:

```bash
pnpm --filter @interrupt-iq/api exec prisma migrate deploy
```

## 3. Worker & Health Verification

- **API Health:** `GET /health` (DB connectivity), `GET /ready`, `GET /live`.
- **Worker Health:** `interruptiq:worker:heartbeat` key in Redis (10s interval, 30s TTL) + graceful `SIGTERM`/`SIGINT` shutdown.
- **Web Health:** Nginx serves static SPA assets and proxies `/api` to `api:3001`.

## 4. Backup & Recovery

- **PostgreSQL:** Schedule automated `pg_dump` snapshots and test `pg_restore` against isolated staging databases before upgrades.
- **Encryption Keys:** Back up `TOKEN_ENCRYPTION_KEY` in a dedicated secrets manager; losing it renders stored `IntegrationConnection` OAuth tokens/PATs unrecoverable (requiring user reauthorization).
- **Logging & Privacy:** Fastify Pino logger redacts authorization headers, cookies, tokens, and SMTP secrets; raw Slack message bodies, calendar titles, and GitHub source code are never persisted.
