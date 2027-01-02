# Natural-Language Policies & Intelligent Recommendations

## 1. Constrained Natural-Language Policy Compiler

`compileNaturalLanguagePolicy()` (`packages/shared/src/focus-report/nl-policy.ts`) parses untrusted user policy instructions deterministically into typed patches against `UserAttentionPreferences`, without external paid LLM calls or arbitrary code/SQL execution.

### Supported Instructions

- **Review request prioritization:** `"Prioritize GitHub review requests"` / `"Do not prioritize GitHub review requests"`
- **GitHub general batching:** `"Batch general GitHub notifications"` / `"Do not batch general GitHub notifications"`
- **Mentions & assignments:** `"Prioritize GitHub mentions"`, `"Prioritize assignments"`
- **Priority / excluded repositories:** `"Prioritize notifications from acme/core-api"`, `"Exclude acme/noisy-repo"`
- **Maximum delay bound:** `"Limit notification delays to 30 minutes"` (strictly bounded `5–240` min)
- **Working hours & IANA timezone:** `"Set my working hours from 9 AM to 6 PM"`, `"Set timezone to Asia/Kolkata"`
- **Policy preset:** `"Use Deep Focus mode during working hours"`, `"Use Balanced mode"`, `"Use Responsive mode"`
- **Safety confirmation:** `"Never delay security alerts"` (confirms `NEVER_SUPPRESS_SECURITY_ALERT` invariant)

### Rejection & Clarification

- **Unsafe / Unsupported:** SQL/code injection, `"Delay security alerts"`, `"Suppress VIP senders"`, and native provider write actions (`"Mute Slack"`, `"Auto-merge PRs"`) are rejected with explicit explanations.
- **Conflicts & Invalid Values:** Contradictory presets/repository actions or out-of-range delays/timezones return `conflict` or `invalid`.
- **Ambiguous Input:** Returns `needs_clarification` with supported example prompts; never invents missing fields.

## 2. Preview, Historical Simulation & Explicit Confirmation

- `POST /api/v1/focus-report/nl-policy/preview` runs the compiler + `runReplaySimulator()` on the user's actual persisted events for both current and proposed policies **without mutating preferences**.
- Users inspect the exact field diff and simulated outcomes (`immediateNotifications`, `deferredNotifications`, `batchedNotifications`, `maximumDelayMinutes`, `safetyOverridesCount`) before clicking **Confirm & Apply Policy** (`PATCH /api/v1/focus-report/preferences`) or **Restore Previous Preferences**.

## 3. Intelligent Recommendations

`GET /api/v1/focus-report/recommendations` derives user-isolated recommendations strictly from observed events and decision reviews (returning `insufficient_data` below 3 events, or `paused` when `analysisPaused: true`):

- Batching repeated low-priority GitHub `subscribed` / `ci_activity` events.
- Suggesting priority repositories with frequent direct developer events.
- Tightening `maximumDelayMinutes` when reviews report `HARMFUL_DELAY`.
- Recommending `DEEP_FOCUS` when interruptions repeatedly hit `focus_block`/`quiet_window`.

Recommendations never auto-modify preferences; users can **Preview**, **Apply**, or **Dismiss** each item.

## 4. Known Limitations

- The parser is a constrained deterministic compiler rather than a general-purpose conversational LLM; phrasing outside supported patterns requests clarification.
- Live external provider verification (Slack, Google Calendar, GitHub) remains pending real provider credentials.
