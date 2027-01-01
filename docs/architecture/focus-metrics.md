# Focus Metrics Mathematical Specification (`metrics-v0.2`)

Let $W$ be the union of user-local working-hour intervals in $[P_{\text{start}}, P_{\text{end}})$ minus `breakPeriods` and `ooo` blocks (`computeEligibleWorkingIntervals`).

- **Eligible Working Minutes (`DERIVED`):** $\sum_{[a,b) \in W} (b - a) / 60000$.
- **Observed Interruptions (`OBSERVED`):** Count of unique deduplicated `InterruptionRecord`s by `id`.
- **Observed & Simulated Gaps (`OBSERVED` / `SIMULATED`):** Split $W$ at unique arrival timestamps (observed) or simulated delivery timestamps within period (simulated). Overnight, weekend, break, and OOO gaps are excluded. Returns `UNAVAILABLE` (`null`) when $W = \emptyset$ or $N = 0$.
- **Simulated Deferral Share (`SIMULATED`):** $(\text{DELAY\_TO\_MEETING\_END} + \text{DELAY\_TO\_BOUNDARY} + \text{BATCH}) / N$, or `UNAVAILABLE` when $N = 0$.
- **Recovery Exposure (`ESTIMATED`):** $(\text{focus\_block} + \text{quiet\_window}) \times \text{recoveryMinutesAssumption}$. Explicitly labeled as an estimate, never measured productivity.
- **Review Metrics (`DERIVED`):** `criticalDelayRate`, `reviewAgreementRate`, `reviewCoverage` return `UNAVAILABLE` when denominators are 0.
