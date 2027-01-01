# Attention Engine v2 Architecture

## 1. Focus State Model & Precedence

All calendar intervals use half-open `[start, end)` semantics. At arrival timestamp `t`:

1. `ooo`: Active calendar block with `kind === 'ooo'`.
2. `non_working_hours`: Timestamp outside user-local `workingDays` / `workingHours` or inside `breakPeriods` (evaluated in user's IANA timezone via `Intl.DateTimeFormat`).
3. `meeting`: Active calendar block with `kind === 'meeting'`.
4. `focus_block`: Active calendar block with `kind === 'focus_block'`.
5. `quiet_window`: Observed inactivity (`t - lastActivityAt >= quietWindowThresholdMinutes`) with no meeting overlap. Missing `lastActivityAt` never infers focus.
6. `unknown`: Explicitly unavailable context -> conservative immediate delivery.
7. `available`: Default working state.

## 2. AI/NLP Extension Points (`types.ts`)

`InterruptionRecord.derivedSignals` (`DerivedInterruptionSignals`) defines typed, provenance-tagged (`provider_metadata`, `deterministic_heuristic`, `user_preference`, `ml_model`, `llm_evaluation`) slots for future intent, urgency, blocker, deadline, incident, and semantic-group signals, without persisting raw message bodies or bypassing deterministic safety rules.
