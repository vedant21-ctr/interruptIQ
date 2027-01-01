# Privacy Architecture & Controls

## 1. Ephemeral Normalization Boundary

- **Slack (`slack.normalizer.ts`):** Inspects `payload.text` transiently in memory to derive `hasUrgencySignal` and `mentionType`, then discards raw message text.
- **Google Calendar (`google.normalizer.ts`):** Inspects `summary` and `attendees` transiently in memory to derive `kind` (`ooo`, `meeting`, `focus_block`, `other`) and `attendeeCount`, then discards titles, descriptions, and email addresses.
- **Logging (`logger.ts`, `app.ts`):** Pino redacts `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, and sensitive fields (`password`, `accessToken`, `refreshToken`, `idToken`, `token`, `secret`).

## 2. Implemented Privacy Preferences (`GET/PATCH /api/v1/privacy/preferences`)

Stored on `User.privacyPreferences` (`Json?`):

- `integrationCollectionEnabled` (`boolean`): When set to `false`, immediately pauses active `IntegrationConnection` rows and prevents `IntegrationsService.runHistoricalSync` from syncing.
- `analysisPaused` (`boolean`): When `true`, blocks new `CriticService.evaluateEpisode` runs.
- `aiProcessingEnabled` (`boolean`): When `false`, blocks external `openai`/`ollama` critic provider calls.
- `retentionDays` (`number | null`, `retentionEnforced: false`): Stored for configuration visibility; **automated scheduled purge is not yet implemented** and is explicitly marked `retentionEnforced: false`.
