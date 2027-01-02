# Gmail Integration Architecture

## 1. Overview

The Gmail integration (`apps/api/src/modules/integrations/gmail/`) reuses InterruptIQ's common `IntegrationAdapter` lifecycle, AES-256-GCM encrypted credential storage, Redis-backed OAuth state + PKCE binding, and BullMQ background worker (`gmail.initial_sync`, `gmail.incremental_sync`).

Gmail connections are stored independently under `provider = 'gmail'` in `IntegrationConnection`, so connecting, pausing, or disconnecting Gmail never affects an existing `google` (Google Calendar) connection.

---

## 2. Authentication & Security Flow

1. `GET /api/v1/integrations/gmail/connect` creates a single-use Redis OAuth state (`provider: 'gmail'`), PKCE `code_verifier` / `S256` challenge, and signed `iiq_oauth_state` HTTP-only binding cookie.
2. Google redirects to `GET /api/v1/integrations/gmail/callback`, which verifies state, session binding, and `data.scope` inclusion of `https://www.googleapis.com/auth/gmail.metadata`.
3. Access and refresh tokens are encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) before database persistence and are never returned in API responses or logs.

---

## 3. Initial & Incremental Synchronization

- **Initial Sync (`fetchHistoricalData`):**
  - Fetches `users/me/profile` to capture the baseline `historyId` and email address.
  - Paginates `users/me/messages?maxResults=50&includeSpamTrash=false` (omitting `q`, which is disallowed under `gmail.metadata`), bounded to 100 messages / 14 days.
  - Fetches `users/me/messages/:id?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`.
- **Incremental Sync (`fetchIncrementalData`):**
  - Calls `users/me/history?startHistoryId=<cursor>&historyTypes=messageAdded`.
  - On `404` (`INVALID_SYNC_TOKEN`), clears the stale cursor and performs a bounded historical resync.
  - Updates `syncCursor` (`historyId`) **only after** all normalized events are persisted.
- **Rate Limits:** `429` and `403 rateLimitExceeded` / `userRateLimitExceeded` map to `ProviderIntegrationError('RATE_LIMITED', ..., retryAfterSeconds)` and delay the BullMQ job cleanly.

---

## 4. Privacy-Preserving Email Intelligence

- `normalizeGmailMessage` skips `SPAM`, `TRASH`, `DRAFT`, and outbound `SENT`-only messages, strips HTML/control characters from headers, and assigns deterministic deduplication IDs (`gmail:<account>:<messageId>`).
- Events are persisted with `source = 'Gmail'` and enriched by `AiIntelligenceService` with `evidenceType = 'provider_metadata'` and thread-level semantic clustering (`gmail:thread:<threadId>`).
- Account deletion (`DELETE /api/v1/users/me`) revokes/removes the `gmail` connection, removes `periodic_gmail_<userId>` BullMQ schedulers, and purges user events, clusters, and embedding cache keys.
