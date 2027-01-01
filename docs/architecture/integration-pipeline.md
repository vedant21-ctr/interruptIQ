# Integration Pipeline Architecture

**Version:** `phase-3`  
**Status:** Implemented (Live provider verification pending external OAuth credentials)

## Lifecycle

1. **Configuration Discovery:** `IntegrationsService.getUserConnections()` derives `NOT_CONFIGURED` vs `NOT_CONNECTED` vs live connection states (`CONNECTED`, `SYNCING`, `PARTIALLY_SYNCED`, `PAUSED`, `REAUTHORIZATION_REQUIRED`, `ERROR`, `DISCONNECTED`) from server env + PostgreSQL `IntegrationConnection`.
2. **OAuth + PKCE + State Binding:** Single-use Redis OAuth state (`oauth-state.service.ts`), PKCE `S256`, and `HttpOnly` session binding cookie. Tokens are encrypted with AES-256-GCM (`v1:keyId:iv:tag:ct`) before persistence.
3. **Ephemeral Normalization Boundary:**
   - **Slack:** Raw message text is inspected in memory (`slack.normalizer.ts`) to extract `mentionType`, `hasUrgencySignal`, `channelType`, `isIncidentChannel`, and then discarded.
   - **Google Calendar:** Raw `summary`, `description`, `attendees`, and meeting links are inspected in memory (`google.normalizer.ts`) to extract `kind`, `isBusy`, `attendeeCount`, and then discarded.
4. **Atomic Deduplication & Persistence:**
   - `Event.providerEventId` + `@@unique([userId, providerEventId])` guarantees historical sync and real-time webhook deliveries never create duplicate logical events.
   - `CalendarBlock.@@unique([userId, providerEventId])` upserts modified events and deletes cancelled events (`status === 'cancelled'`).
5. **Attention Engine v0.2 Connection:** Each newly persisted interruption is evaluated read-only via `inferFocusStateWithReason` + `evaluateShadowPolicy` and persisted as a `Decision` without emitting fake live user notifications.
6. **Privacy Enforcement:** `integrationCollectionEnabled === false`, `analysisPaused === true`, `PAUSED`, or `DISCONNECTED` halts both webhook ingestion and background worker syncs.
