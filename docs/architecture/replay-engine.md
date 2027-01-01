# Counterfactual Replay Engine (`simulator.ts`)

1. **Deduplicate & Sort:** `deduplicateInterruptions` keeps earliest arrival per stable event `id`.
2. **Causal Arrival Inference:** Infers focus state at `receivedAt` using only calendar blocks active at arrival and prior `lastActivityAt` (no future leakage).
3. **Bounded Policy Evaluation:** Evaluates `BALANCED`, `DEEP_FOCUS`, or `RESPONSIVE` (`shadow-v0.2`) with `maxDelayDeadline = receivedAt + maximumDelayMinutes`.
4. **Simulated Delivery Instances:** Produces `SimulatedDeliveryInstance[]` with `simulatedDeliveryAt`, `delayMinutes`, `deliveredWithinPeriod`, and shared `batchId` for `BATCH` outcomes.
5. **Deterministic Stratified Sampling:** `selectStratifiedReviewQueue` buckets decisions by `(source, outcome, focusState, hasUrgencySignal)`, prioritizes unreviewed items, and samples round-robin using a deterministic FNV-1a hash seed.
