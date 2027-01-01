# Attention Engine Verification & Before/After Examples

**Date:** 2026-12-31  
**Branch:** `chore/project-recovery`

## Before-and-After Fixture Comparisons (Synthetic Fixtures)

### 1. Empty Dataset (`0` events, 1 working day `09:00–18:00 UTC`)

- **Before (`v0.1`):** `longestProtectedBlockMinutes = 480`, `fragmentationScoreMinutes = 480` (misleading hardcoded 8h values).
- **After (`v0.2`):** `eligibleWorkingMinutes = 540` (`DERIVED`), `longestProtectedBlockMinutes = null` (`UNAVAILABLE`: insufficient events), `fragmentationScoreMinutes = null` (`UNAVAILABLE`).

### 2. Multi-Day Overnight & Weekend Dataset (Fri `10:00Z` & Mon `10:00Z`)

- **Before (`v0.1`):** Raw timestamp diff `Mon 10:00Z - Fri 10:00Z = 4320 min` (72 hours including weekend & nights counted as a single "protected block").
- **After (`v0.2`):** `eligibleWorkingIntervals` clips strictly to Fri `09:00–18:00Z` and Mon `09:00–18:00Z`, excluding Sat/Sun and overnight hours (`longestObservedGapMinutes <= 480 min`).

### 3. Policy Comparison (`BALANCED` vs `DEEP_FOCUS` vs `RESPONSIVE`)

- On a synthetic 90-minute meeting + quiet-window fixture, `DEEP_FOCUS` allows up to `90 min` delay, `BALANCED` caps at `60 min`, and `RESPONSIVE` caps at `20 min` and delivers immediately during quiet windows.
  _(Note: Simulated results are counterfactual estimates on synthetic fixtures, not measured real-user productivity.)_
