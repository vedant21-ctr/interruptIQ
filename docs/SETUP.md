# Local Development Setup Guide

## Requirements

- **Node.js:** `24 LTS` (see `.nvmrc`; `>=24.0.0` supported)
- **pnpm:** `9.15.9` (`packageManager` in root `package.json`)
- **PostgreSQL 15**, **Redis 7**, and **Mailpit** (provided via `docker-compose.yml` for local DB, queues, and SMTP capture on `localhost:1025` / Web UI `http://localhost:8025`)

## Installation Steps

1. Install project dependencies deterministically:

   ```bash
   pnpm install --frozen-lockfile
   ```

2. Copy the environment template:

   ```bash
   cp .env.example .env
   ```

3. Start PostgreSQL, Redis, and Mailpit:

   ```bash
   docker compose up -d postgres redis mailpit
   ```

4. Generate Prisma client and apply migrations to the development database:

   ```bash
   set -a && source .env && set +a
   pnpm --filter @interrupt-iq/api exec prisma generate
   pnpm --filter @interrupt-iq/api exec prisma migrate deploy
   ```

5. Boot the development services (API on `:3001`, Web on `:5173`):
   ```bash
   pnpm run dev
   ```

## Running Tests & Coverage

Integration tests in `apps/api` use an isolated `interrupt_iq_test` database by default (`TEST_DATABASE_URL` in `apps/api/vitest.config.ts`) and will refuse to run against non-test databases.

1. Create and migrate the test database once:

   ```bash
   docker exec interrupt-iq-postgres psql -U postgres -c "CREATE DATABASE interrupt_iq_test;"
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/interrupt_iq_test?schema=public" \
     pnpm --filter @interrupt-iq/api exec prisma migrate deploy
   ```

2. Run all quality checks and test suites:

   ```bash
   pnpm run format:check
   pnpm run lint
   pnpm run typecheck
   pnpm run build
   pnpm run test
   pnpm run test:coverage
   ```

3. Run an individual workspace suite:
   ```bash
   pnpm --filter @interrupt-iq/api test
   pnpm --filter @interrupt-iq/shared test
   pnpm --filter @interrupt-iq/web test
   ```

## Docker Full-Stack Verification

```bash
docker compose up -d --build
curl http://localhost:3001/health
curl http://localhost:3001/ready
curl http://localhost:3001/live
curl -I http://localhost:80/
curl -I http://localhost:8025/
```

## Troubleshooting

- **Prisma CLI cannot find `DATABASE_URL`:** Prisma reads `apps/api/.env` by default when run inside `apps/api`. Export variables from the root `.env` (`set -a && source .env && set +a`) before running `prisma` commands.
- **Module resolution error:** Ensure workspace packages are built (`pnpm --filter "./packages/*" build`) and `tsconfig.base.json` path mappings match `packages/*`.
