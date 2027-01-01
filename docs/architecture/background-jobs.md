# Background Jobs Architecture (BullMQ + Redis)

**Queue Name:** `interruptiq-integration-jobs`  
**Worker Entrypoint:** `apps/api/src/worker.ts` (`pnpm --filter @interrupt-iq/api worker`)

## Supported Job Types

- `slack.initial_sync` / `slack.incremental_sync`
- `slack.event_process` (contains normalized `InterruptionRecord` metadata only — **no** raw Slack text or OAuth tokens)
- `google.initial_sync` / `google.incremental_sync`
- `integration.token_refresh`

## Reliability & Safety Controls

- **Bounded Retries & Backoff:** 5 attempts with exponential backoff (`delay: 2000ms`), plus jittered `moveToDelayed` on HTTP `429 Retry-After` (`RATE_LIMITED`).
- **Per-Connection Locking:** `LockService.acquire('sync:lock:<userId>:<provider>', 120000)` prevents concurrent overlapping syncs for the same user/provider.
- **Pause/Privacy Re-check:** Every worker execution re-checks `isIntegrationCollectionEnabled(userId)` and connection status before running and before finalizing `CONNECTED`.
- **Health & Graceful Shutdown:** Worker publishes `interruptiq:worker:heartbeat` to Redis every 10s (TTL 30s) and handles `SIGTERM`/`SIGINT` by closing BullMQ workers, Redis, and Prisma cleanly.
