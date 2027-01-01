# Developer Attention Intelligence

## Provider-Derived Signal Classification

`github.normalizer.ts` maps official GitHub notification `reason` values into deterministic `GitHubNotificationReason` categories (`UNKNOWN` fallback for unrecognized reasons):

- `security_alert`: Critical security-sensitive event (`NEVER_SUPPRESS_SECURITY_ALERT`).
- `review_requested`: Potential direct PR review action required (`GITHUB_REVIEW_REQUEST_PRIORITY`).
- `assign`: User assignment-related event (`GITHUB_ASSIGNMENT_PRIORITY`).
- `mention`: Direct `@mention` (`DIRECT_MENTION_URGENT`).
- `team_mention`: Team-level mention (`GITHUB_TEAM_MENTION`, batched during focus).
- `ci_activity`: Workflow/check activity (`GITHUB_CI_ACTIVITY_CONSERVATIVE`, batched during focus; **never assumed failed**).
- `subscribed`, `state_change`, `author`, `comment`, `UNKNOWN`: Conservative batching or thread-reply handling (`GITHUB_SUBSCRIBED_BATCH`).

All signals carry `provenance: 'provider_metadata'` and plug into `DerivedInterruptionSignals` for future NLP/ML enrichment.

## Policy Engine & Repository Preferences

`evaluateShadowPolicy` (`packages/shared/src/focus-report/policy.ts`) evaluates GitHub notifications within the same unified read-only Shadow Policy v0.2 engine:

1. **Critical Safeguards:** `security_alert` (`NEVER_SUPPRESS_SECURITY_ALERT`) and `priorityRepositories` (`NEVER_SUPPRESS_PRIORITY_REPO`) always deliver immediately and cannot be bypassed.
2. **Focus Context Rules:** During `focus_block` or `quiet_window`, `prioritizeReviewRequests`, `prioritizeAssignments`, `prioritizeMentions`, and `batchGeneralGithubActivity` govern immediate delivery vs bounded batching/deferral (always clamped by `maximumDelayMinutes`).
3. **Developer Queue:** The Unified Inbox (`/app/inbox`) provides a **Developer Queue** tab grouping GitHub records by reason (clearly labeling historical `review_requested` notifications) with repository/reason filters and safe `https://github.com/...` links.
