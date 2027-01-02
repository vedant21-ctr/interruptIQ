import { inferFocusStateWithReason } from './focus-state';
import { calculateFocusReportMetrics, isHarmfulVerdict } from './metrics';
import { evaluateShadowPolicy, POLICY_PRESETS, resolvePolicyConfig } from './policy';
import {
  DecisionReview,
  DerivedCalendarBlock,
  FocusReport,
  InterruptionRecord,
  PolicyComparisonItem,
  PolicyComparisonResult,
  PolicyConfig,
  PolicyPresetName,
  ShadowDecision,
  SimulatedDeliveryInstance,
  UserSettings,
} from './types';

export interface ReplaySimulatorOptions {
  periodStart?: string;
  periodEnd?: string;
  policyConfig?: Partial<PolicyConfig>;
  queueSize?: number;
  immediateSampleSize?: number;
  seed?: string;
}

/**
 * Deterministic 32-bit FNV-1a hash for seeded stratified review sampling.
 */
function deterministicHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deduplicates interruption records by stable ID, keeping earliest occurrence.
 */
export function deduplicateInterruptions(
  interruptions: InterruptionRecord[]
): InterruptionRecord[] {
  const seen = new Map<string, InterruptionRecord>();
  const sorted = [...interruptions].sort(
    (a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime()
  );
  for (const item of sorted) {
    if (!seen.has(item.id)) {
      seen.set(item.id, item);
    }
  }
  return Array.from(seen.values());
}

/**
 * Stratified deterministic review sampling across (source, outcome, focusState, urgency).
 * Prioritizes unreviewed decisions before already-reviewed decisions.
 */
export function selectStratifiedReviewQueue(
  decisions: ShadowDecision[],
  processedRecords: InterruptionRecord[],
  reviewMap: Map<string, DecisionReview>,
  queueSize: number = 20,
  seed: string = 'shadow-v0.2'
): FocusReport['sampledReviewQueue'] {
  if (queueSize <= 0 || decisions.length === 0) return [];

  const recordMap = new Map<string, InterruptionRecord>();
  for (const r of processedRecords) recordMap.set(r.id, r);

  // Group into strata buckets
  const buckets = new Map<
    string,
    Array<{
      interruption: InterruptionRecord;
      decision: ShadowDecision;
      existingReview?: DecisionReview;
    }>
  >();

  for (const dec of decisions) {
    const interruption = recordMap.get(dec.interruptionId);
    if (!interruption) continue;
    const stratum = [
      interruption.source,
      dec.outcome,
      interruption.stateAtArrival || 'available',
      interruption.hasUrgencySignal ? 'urgent' : 'normal',
    ].join('|');

    if (!buckets.has(stratum)) buckets.set(stratum, []);
    buckets.get(stratum)!.push({
      interruption,
      decision: dec,
      existingReview: reviewMap.get(dec.interruptionId),
    });
  }

  // Sort items within each bucket: unreviewed first, then deterministic seeded hash
  const sortedBucketKeys = Array.from(buckets.keys()).sort();
  for (const key of sortedBucketKeys) {
    buckets.get(key)!.sort((a, b) => {
      const aReviewed = a.existingReview ? 1 : 0;
      const bReviewed = b.existingReview ? 1 : 0;
      if (aReviewed !== bReviewed) return aReviewed - bReviewed;
      return (
        deterministicHash(`${seed}:${a.interruption.id}`) -
        deterministicHash(`${seed}:${b.interruption.id}`)
      );
    });
  }

  // Round-robin pick across strata for balanced representation
  const selected: FocusReport['sampledReviewQueue'] = [];
  let added = true;
  while (selected.length < queueSize && added) {
    added = false;
    for (const key of sortedBucketKeys) {
      if (selected.length >= queueSize) break;
      const bucket = buckets.get(key)!;
      if (bucket.length > 0) {
        selected.push(bucket.shift()!);
        added = true;
      }
    }
  }

  return selected;
}

/**
 * Counterfactual Replay Simulator Engine (v2).
 * Processes deduplicated interruptions chronologically, infers focus state,
 * evaluates bounded shadow policy, groups batched deliveries, and computes
 * mathematically sound metrics + stratified review queues.
 */
export function runReplaySimulator(
  calendarBlocks: DerivedCalendarBlock[],
  interruptions: InterruptionRecord[],
  reviews: DecisionReview[] = [],
  config: UserSettings,
  options: ReplaySimulatorOptions = {}
): FocusReport {
  const sortedInterruptions = deduplicateInterruptions(interruptions);
  const policyCfg = resolvePolicyConfig(config, options.policyConfig);

  const periodStart =
    options.periodStart ||
    (sortedInterruptions.length > 0 ? sortedInterruptions[0].receivedAt : new Date().toISOString());
  const periodEnd =
    options.periodEnd ||
    (sortedInterruptions.length > 0
      ? sortedInterruptions[sortedInterruptions.length - 1].receivedAt
      : new Date().toISOString());
  const periodEndMs = new Date(periodEnd).getTime();

  let lastActivityAt: string | null = null;
  const processedRecords: InterruptionRecord[] = [];
  const decisions: ShadowDecision[] = [];
  const simulatedDeliveries: SimulatedDeliveryInstance[] = [];

  for (const record of sortedInterruptions) {
    // 1. Infer Focus State at arrival timestamp (no future leakage)
    const stateInference = inferFocusStateWithReason(
      calendarBlocks,
      lastActivityAt,
      record.receivedAt,
      config,
      { developerContext: record.developerContext || null }
    );

    const recordWithState: InterruptionRecord = {
      ...record,
      stateAtArrival: stateInference.state,
    };
    processedRecords.push(recordWithState);

    // 2. Resolve Context Boundary Timestamps (only blocks active at arrival)
    const arrivalMs = new Date(record.receivedAt).getTime();
    const meetingBlock = calendarBlocks.find((b) => {
      if (b.kind !== 'meeting') return false;
      const startMs = new Date(b.start).getTime();
      const endMs = new Date(b.end).getTime();
      return arrivalMs >= startMs && arrivalMs < endMs;
    });

    const focusBlock = calendarBlocks.find((b) => {
      if (b.kind !== 'focus_block') return false;
      const startMs = new Date(b.start).getTime();
      const endMs = new Date(b.end).getTime();
      return arrivalMs >= startMs && arrivalMs < endMs;
    });

    const batchWindowMs = policyCfg.batchWindowMinutes * 60_000;
    const nextBatchMs = Math.ceil((arrivalMs + 1) / batchWindowMs) * batchWindowMs;

    const boundaryInfo = {
      meetingEndAt: meetingBlock ? meetingBlock.end : undefined,
      nextFocusBoundaryAt: focusBlock ? focusBlock.end : undefined,
      nextBatchWindowAt: new Date(nextBatchMs).toISOString(),
      stateReason: stateInference.reason,
    };

    // 3. Evaluate Pure Shadow Policy
    const decision = evaluateShadowPolicy(
      recordWithState,
      stateInference.state,
      config,
      boundaryInfo,
      policyCfg
    );
    decisions.push(decision);

    // 4. Construct Simulated Delivery Instance
    const deliverMs = new Date(decision.wouldDeliverAt).getTime();
    const delayMinutes = Math.max(0, Math.round((deliverMs - arrivalMs) / 60_000));
    const batchId =
      decision.outcome === 'BATCH' ? `batch-${Math.floor(deliverMs / batchWindowMs)}` : undefined;

    simulatedDeliveries.push({
      interruptionId: record.id,
      originalArrivalAt: record.receivedAt,
      simulatedDeliveryAt: decision.wouldDeliverAt,
      outcome: decision.outcome,
      delayMinutes,
      deliveredWithinPeriod: Number.isFinite(periodEndMs) ? deliverMs <= periodEndMs : true,
      batchId,
    });

    // Update last activity timestamp tracking
    lastActivityAt = record.receivedAt;
  }

  // 5. Calculate Focus Report Metrics
  const metrics = calculateFocusReportMetrics(processedRecords, decisions, reviews, config, {
    periodStart,
    periodEnd,
    calendarBlocks,
    simulatedDeliveries,
  });

  // 6. Select Stratified Review Queue (Delayed/Batched) & Immediate Sample Queue
  const reviewMap = new Map<string, DecisionReview>();
  for (const rv of reviews) reviewMap.set(rv.interruptionId, rv);

  const delayedDecisions = decisions.filter(
    (d) =>
      d.outcome === 'DELAY_TO_MEETING_END' ||
      d.outcome === 'DELAY_TO_BOUNDARY' ||
      d.outcome === 'BATCH'
  );
  const immediateDecisions = decisions.filter((d) => d.outcome === 'DELIVER');

  const queueSize = options.queueSize ?? 20;
  const immediateSampleSize = options.immediateSampleSize ?? 5;
  const seed = options.seed || `${config.userId}:${periodStart}`;

  const sampledQueue = selectStratifiedReviewQueue(
    delayedDecisions,
    processedRecords,
    reviewMap,
    queueSize,
    seed
  );

  const immediateSampleQueue = selectStratifiedReviewQueue(
    immediateDecisions,
    processedRecords,
    reviewMap,
    immediateSampleSize,
    `${seed}:immediate`
  );

  return {
    id: `report-${config.userId}-${policyCfg.preset}-${deterministicHash(seed)}`,
    userId: config.userId,
    periodStart,
    periodEnd,
    generatedAt: new Date().toISOString(),
    policyVersion: 'shadow-v0.2',
    policyPreset: policyCfg.preset,
    metricVersion: 'metrics-v0.2',
    assumptions: config,
    metrics,
    simulatedDeliveries,
    sampledReviewQueue: sampledQueue,
    immediateSampleQueue,
  };
}

/**
 * Evaluates BALANCED, DEEP_FOCUS, and RESPONSIVE presets over the same historical dataset.
 */
export function comparePolicies(
  calendarBlocks: DerivedCalendarBlock[],
  interruptions: InterruptionRecord[],
  reviews: DecisionReview[] = [],
  config: UserSettings,
  options: Omit<ReplaySimulatorOptions, 'policyConfig'> = {}
): PolicyComparisonResult {
  const presets: PolicyPresetName[] = ['BALANCED', 'DEEP_FOCUS', 'RESPONSIVE'];
  const uniqueInterruptions = deduplicateInterruptions(interruptions);
  const comparisons: PolicyComparisonItem[] = [];
  let eligibleWorkingMinutes = 0;
  let periodStart = options.periodStart || '';
  let periodEnd = options.periodEnd || '';

  for (const preset of presets) {
    const report = runReplaySimulator(calendarBlocks, uniqueInterruptions, reviews, config, {
      ...options,
      policyConfig: POLICY_PRESETS[preset],
    });
    eligibleWorkingMinutes = report.metrics.eligibleWorkingMinutes.value;
    periodStart = report.periodStart;
    periodEnd = report.periodEnd;

    const outcomes = report.metrics.outcomeBreakdown.value;
    const reviewedHarmfulDelays = reviews.filter((r) => isHarmfulVerdict(r.verdict)).length;

    const dataLimitations: string[] = [];
    if (uniqueInterruptions.length === 0) {
      dataLimitations.push('Zero interruptions in period');
    }
    if (eligibleWorkingMinutes === 0) {
      dataLimitations.push('Zero eligible working minutes in period');
    }
    if (reviews.length === 0) {
      dataLimitations.push('No user review labels available');
    }

    comparisons.push({
      preset,
      immediateDeliveries: outcomes.DELIVER,
      delayedEvents: outcomes.DELAY_TO_MEETING_END + outcomes.DELAY_TO_BOUNDARY,
      batchedEvents: outcomes.BATCH,
      averageDelayMinutes: report.metrics.averageDelayMinutes.value,
      maxDelayMinutes: report.metrics.maxDelayMinutes.value,
      longestSimulatedGapMinutes: report.metrics.longestSimulatedGapMinutes.value,
      reviewedHarmfulDelays,
      dataLimitations,
    });
  }

  return {
    userId: config.userId,
    periodStart,
    periodEnd,
    totalUniqueInterruptions: uniqueInterruptions.length,
    eligibleWorkingMinutes,
    comparisons,
  };
}
