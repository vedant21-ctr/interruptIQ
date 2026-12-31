# Integrations & Analytics Audit

**Scope:** `apps/api/src/modules/integrations/*`, `apps/api/src/modules/focus-report/*`, `packages/shared/src/focus-report/*`

## 1. Slack & Google Calendar Flow Trace

1. **Connect (`GET /api/v1/integrations/:provider/connect`):** Generates unsigned base64 `{ userId, nonce: Date.now() }` and returns OAuth URL. If `SLACK_CLIENT_ID` / `GOOGLE_CLIENT_ID` are unset, uses `'mock-slack-client-id'` / `'mock-google-client-id'`.
2. **Callback (`GET /api/v1/integrations/:provider/callback`):** Decodes `state` without verifying signature/nonce, exchanges `code` (or returns `mock-*` tokens when client credentials are unset), upserts `IntegrationConnection` with plaintext tokens, and triggers `runHistoricalSync` fire-and-forget.
3. **Token Refresh (`IntegrationsService.getValidTokens`):** Checks `expiresAt` within 5 minutes and calls `refreshAccessToken`. Works for mock and real OAuth flows, though `GoogleCalendarAdapter.exchangeAuthorizationCode` omits `providerAccountId` in real OAuth mode.
4. **Historical Sync (`runHistoricalSync`):**
   - Fetches 14 days of Slack conversations/history or Google primary calendar events (`mock-*` tokens return 2 hardcoded fixtures each).
   - `normalizeSlackMessage` and `normalizeGoogleCalendarEvent` discard raw message text, calendar summaries, descriptions, and attendee emails in memory.
   - Persists `Event` (with `source: 'Slack'`) and `CalendarBlock` (`provider: 'google'`).
5. **Real-Time Slack Webhook (`POST /integrations/slack/events`):**
   - Verifies HMAC-SHA256 only if `SLACK_SIGNING_SECRET`, `x-slack-signature`, and `x-slack-request-timestamp` are all present (if `SLACK_SIGNING_SECRET` is unset, accepts unauthenticated requests).
   - Calls `normalizeSlackMessage(msg, 'system-slack-user', msg.user)` and logs metadata, **without persisting to `Event` or triggering `DecisionService`**.
6. **Pause / Resume / Disconnect:** Implemented (`POST /:provider/pause`, `POST /:provider/resume`, `DELETE /:provider`). Disconnecting deletes `IntegrationConnection` only; previously synced `Event` and `CalendarBlock` records are retained.

## 2. Focus Report & Analytics Mathematical Audit

| Metric / Logic                                                  | Classification      | Audit Finding                                                                                                                                                                                                                     |
| --------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `totalInterruptions`                                            | MEASURED            | Accurate count of `Event` rows with `source: 'Slack'` in window.                                                                                                                                                                  |
| `interruptionsByState`                                          | MEASURED            | Accurate distribution, but `inferFocusState` uses `getUTCHours()` (`focus-state.ts:77`) and ignores `workingHours.tz`.                                                                                                            |
| `outcomeBreakdown` & `estimatedAvoidableShare`                  | DERIVED             | Accurate against `evaluateShadowPolicy`, but `FocusReportService` hardcodes `workingHours: 09:00-18:00 UTC` and empty VIP lists.                                                                                                  |
| `fragmentationScoreMinutes` & `longestProtectedBlockMinutes`    | DERIVED (**Buggy**) | `metrics.ts:135-166`: (a) 0 records returns `480` min; (b) <=1 delivered record returns `240`/`480` min; (c) gaps between consecutive delivered timestamps include overnight/weekend/OOO hours, inflating protected block length. |
| `estimatedRecoveryCostMinutes` & `teamChannelCostEngineerHours` | ESTIMATED           | Uses 23-min recovery assumption; `teamChannelCostEngineerHours` divides by 60 for single-user broadcast count without team size multiplier.                                                                                       |
| `sampledReviewQueue`                                            | Sampling            | `simulator.ts:78` takes `delayedDecisions.slice(0, 20)` (first 20 chronologically), introducing time-of-period bias.                                                                                                              |
| `criticalDelayRate` & `adjustedAvoidableShare`                  | DERIVED             | `adjustedAvoidableCount = Math.max(0, avoidableCount - hurtReviews)` assumes all `hurtReviews` correspond to items in `avoidableCount`.                                                                                           |

## 3. Requirements for Planned Integrations

- **GitHub:** GitHub App / OAuth (`repo`, `notifications`, `read:user`), webhook receiver (`X-Hub-Signature-256`), normalizer for PR review requests, CI failures, and mentions.
- **Gmail:** Google OAuth (`gmail.readonly`), Pub/Sub watch + `history.list` incremental sync, thread/sender/label normalizer discarding body text.
- **VS Code:** Local extension + PAT/device-auth token, active editor/debugging/terminal telemetry -> `ContextSnapshot` / focus inference signals.
- **Discord / Linear / Microsoft Teams:** Provider-specific `IntegrationAdapter` implementations, OAuth/webhook signature verification, normalizers mapping to `InterruptionRecord` + `IntegrationConnection` enum expansion.
