# GitHub Integration Architecture

## Overview

`GitHubAdapter` (`apps/api/src/modules/integrations/github/github.adapter.ts`) implements the shared `IntegrationAdapter` contract alongside `SlackAdapter` and `GoogleCalendarAdapter`, while keeping GitHub-specific REST notification polling and normalization isolated inside `apps/api/src/modules/integrations/github/`.

## Conditional Polling & Rate-Limit Compliance

- **Conditional Requests:** Sends `If-Modified-Since` using the persisted `Last-Modified` header (`syncCursor`). `HTTP 304 Not Modified` short-circuits cleanly with zero duplicate events.
- **Polling Interval (`X-Poll-Interval`):** Persists `pollIntervalSeconds` (clamped `>= 60s`) and `nextPollAt` in `IntegrationConnection.syncState`. BullMQ periodic schedulers (`periodic_github_<userId>`) and `worker.ts` skip premature incremental polls before `nextPollAt`.
- **Rate Limits:** Handles `HTTP 403` / `HTTP 429` with `Retry-After` or `x-ratelimit-reset`, throwing `ProviderIntegrationError('RATE_LIMITED', ..., retryAfterSeconds)` so BullMQ reschedules with jitter.
- **Pagination:** Follows `Link: <...>; rel="next"` headers strictly on `api.github.com` up to `maxPages = 5` per run and marks `PARTIALLY_SYNCED` when additional pages remain.

## Thread Identity & Deduplication

- Logical thread identity is derived from `github:<providerAccountId>:<thread.id>:<thread.updated_at>`.
- Unchanged threads across polling cycles collide atomically on `Event(userId, providerEventId)` (`P2002`) without creating duplicate interruption records or inflating Focus Report counts.
- Meaningful updates advancing `updated_at` create a new versioned observation.

## Data Minimization & Privacy

- Only structural metadata is persisted: `threadId`, `repositoryFullName`, `subjectType`, `reason`, `unread`, `lastReadAt`, `updatedAt`, and a safely constructed `https://github.com/...` URL.
- Raw subject titles, private issue/PR bodies, comments, and repository source code are **never fetched or persisted**.
- Excluded repositories (`excludedRepositories`) and non-allowlisted repositories (`includedRepositories`) are filtered prior to persistence.

## Future Repository-Scoped GitHub App Extension

A future milestone will introduce a separate repository-scoped **GitHub App** integration for:

- Pull request webhooks (`pull_request`, `pull_request_review`)
- Check runs and workflow runs (`check_run`, `workflow_run`)
- Issue events and GitHub App installation lifecycle (`installation`, `installation_repositories`)

That App integration will be strictly distinct from the current personal `/notifications` Classic PAT connection.
