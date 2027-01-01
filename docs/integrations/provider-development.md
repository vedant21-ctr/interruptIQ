# Provider Development Guide

New providers (`github`, `gmail`, `linear`, `vscode`) implement the `IntegrationAdapter` interface in `apps/api/src/modules/integrations/integration.interface.ts`:

- `isConfigured(): boolean`
- `getSetupInstructions(): string`
- `getAuthorizationUrl(userId, state, codeChallenge?)`
- `exchangeAuthorizationCode(code, redirectUri?, codeVerifier?)`
- `refreshAccessToken(refreshToken)`
- `revokeConnection(accessToken)`
- `fetchHistoricalData(userId, tokens, timeRange, cursor?)`
- `fetchIncrementalData?(userId, tokens, syncToken)`

## Privacy & Deduplication Requirements

1. **Ephemeral Normalization:** Inspect raw payloads in memory inside `<provider>.normalizer.ts`, extract derived metadata only, and discard raw text/titles/attendees before persistence or queue serialization.
2. **Stable IDs:** Prefix `providerEventId` with `<provider>:<workspaceOrCalendarId>:<nativeId>` so `@@unique([userId, providerEventId])` enforces atomic idempotency.
3. **Production Safety:** Never fall back to mock tokens or fixture data when `NODE_ENV === 'production'` or `ALLOW_MOCK_INTEGRATIONS !== 'true'`.
