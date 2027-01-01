import {
  computeEligibleWorkingIntervals,
  HalfOpenInterval,
  sumIntervalMinutes,
} from './time-model';
import {
  DecisionReview,
  DerivedCalendarBlock,
  FocusReportMetrics,
  FocusState,
  InterruptionRecord,
  PolicyOutcome,
  ReviewVerdict,
  ShadowDecision,
  SimulatedDeliveryInstance,
  UserSettings,
} from './types';

export interface MetricsCalculationContext {
  periodStart?: string;
  periodEnd?: string;
  calendarBlocks?: DerivedCalendarBlock[];
  simulatedDeliveries?: SimulatedDeliveryInstance[];
}

export function isHarmfulVerdict(verdict: ReviewVerdict | string): boolean {
  return (
    verdict === 'hurt' ||
    verdict === 'DISAGREE' ||
    verdict === 'HARMFUL_DELAY' ||
    verdict === 'SHOULD_HAVE_DELIVERED_IMMEDIATELY'
  );
}

export function isAgreementVerdict(verdict: ReviewVerdict | string): boolean {
  return verdict === 'fine' || verdict === 'AGREE' || verdict === 'CORRECT';
}

export function isUncertainVerdict(verdict: ReviewVerdict | string): boolean {
  return verdict === 'unsure' || verdict === 'UNSURE';
}

/**
 * Splits half-open eligible intervals at unique event/delivery timestamps.
 * Returns the resulting interruption-free intervals within eligible working hours.
 */
export function splitIntervalsAtTimestamps(
  eligibleIntervals: HalfOpenInterval[],
  timestampsMs: number[]
): HalfOpenInterval[] {
  if (eligibleIntervals.length === 0) return [];
  const uniqueSorted = Array.from(new Set(timestampsMs.filter(Number.isFinite))).sort(
    (a, b) => a - b
  );
  if (uniqueSorted.length === 0) return eligibleIntervals;

  const result: HalfOpenInterval[] = [];
  for (const iv of eligibleIntervals) {
    let cursor = iv.startMs;
    for (const ts of uniqueSorted) {
      if (ts <= cursor) continue;
      if (ts >= iv.endMs) break;
      result.push({ startMs: cursor, endMs: ts });
      cursor = ts;
    }
    if (iv.endMs > cursor) {
      result.push({ startMs: cursor, endMs: iv.endMs });
    }
  }
  return result;
}

/**
 * Pure function calculating Focus Report v2 metrics.
 * Every metric is explicitly classified as OBSERVED, DERIVED, SIMULATED, ESTIMATED, or UNAVAILABLE.
 * Eliminates hardcoded placeholder durations (e.g. 480m on empty datasets) and excludes
 * overnight/weekend/OOO periods from focus opportunity gaps.
 */
export function calculateFocusReportMetrics(
  records: InterruptionRecord[],
  decisions: ShadowDecision[],
  reviews: DecisionReview[],
  config: UserSettings,
  ctx: MetricsCalculationContext = {}
): FocusReportMetrics {
  const totalCount = records.length;

  // 1. Interruptions by Focus State & Source (OBSERVED)
  const stateCounts: Record<FocusState, number> = {
    ooo: 0,
    meeting: 0,
    focus_block: 0,
    quiet_window: 0,
    available: 0,
    non_working_hours: 0,
    unknown: 0,
  };
  const sourceCounts: Record<string, number> = {};

  for (const r of records) {
    const state = r.stateAtArrival || 'available';
    stateCounts[state] = (stateCounts[state] || 0) + 1;
    sourceCounts[r.source] = (sourceCounts[r.source] || 0) + 1;
  }

  // 2. Policy Outcome Breakdown (SIMULATED)
  const outcomeCounts: Record<PolicyOutcome, number> = {
    DELIVER: 0,
    DELAY_TO_MEETING_END: 0,
    DELAY_TO_BOUNDARY: 0,
    BATCH: 0,
  };
  for (const d of decisions) {
    outcomeCounts[d.outcome] = (outcomeCounts[d.outcome] || 0) + 1;
  }

  // 3. Delay Statistics (SIMULATED)
  const delayedItems = (ctx.simulatedDeliveries || []).filter((d) => d.outcome !== 'DELIVER');
  const averageDelayVal =
    delayedItems.length > 0
      ? Number(
          (delayedItems.reduce((sum, d) => sum + d.delayMinutes, 0) / delayedItems.length).toFixed(
            1
          )
        )
      : null;
  const maxDelayVal =
    delayedItems.length > 0
      ? Number(Math.max(...delayedItems.map((d) => d.delayMinutes)).toFixed(1))
      : null;

  // 4. Eligible Working Intervals & Interruption-Free Opportunities (DERIVED / SIMULATED)
  const periodStartMs = ctx.periodStart
    ? new Date(ctx.periodStart).getTime()
    : records.length > 0
      ? Math.min(...records.map((r) => new Date(r.receivedAt).getTime()))
      : NaN;
  const periodEndMs = ctx.periodEnd
    ? new Date(ctx.periodEnd).getTime()
    : records.length > 0
      ? Math.max(...records.map((r) => new Date(r.receivedAt).getTime())) + 60_000
      : NaN;

  const eligibleIntervals =
    Number.isFinite(periodStartMs) && Number.isFinite(periodEndMs) && periodEndMs > periodStartMs
      ? computeEligibleWorkingIntervals(
          periodStartMs,
          periodEndMs,
          {
            timezone: config.workingHours.tz || 'UTC',
            workingDays: config.workingDays ?? [1, 2, 3, 4, 5],
            workingHours: { start: config.workingHours.start, end: config.workingHours.end },
            breakPeriods: config.breakPeriods,
          },
          ctx.calendarBlocks || []
        )
      : [];

  const eligibleWorkingMinutes = Math.round(sumIntervalMinutes(eligibleIntervals));

  const arrivalTimestamps = records.map((r) => new Date(r.receivedAt).getTime());
  const deliveryTimestamps = ctx.simulatedDeliveries
    ? ctx.simulatedDeliveries
        .filter((d) => d.deliveredWithinPeriod)
        .map((d) => new Date(d.simulatedDeliveryAt).getTime())
    : decisions
        .filter((d) => d.outcome === 'DELIVER')
        .map((d) => new Date(d.wouldDeliverAt).getTime());

  const observedGaps = splitIntervalsAtTimestamps(eligibleIntervals, arrivalTimestamps).map((g) =>
    Math.round((g.endMs - g.startMs) / 60_000)
  );
  const simulatedGaps = splitIntervalsAtTimestamps(eligibleIntervals, deliveryTimestamps).map((g) =>
    Math.round((g.endMs - g.startMs) / 60_000)
  );

  const hasGapData = eligibleWorkingMinutes > 0 && totalCount > 0;
  const longestObservedGap =
    hasGapData && observedGaps.length > 0 ? Math.max(...observedGaps) : null;
  const longestSimulatedGap =
    hasGapData && simulatedGaps.length > 0 ? Math.max(...simulatedGaps) : null;
  const medianSimulatedGap = hasGapData ? computeMedian(simulatedGaps) : null;

  // 5. Avoidable Share & Review-Based Evaluation
  const avoidableCount =
    outcomeCounts.DELAY_TO_MEETING_END + outcomeCounts.DELAY_TO_BOUNDARY + outcomeCounts.BATCH;
  const estimatedAvoidableShare =
    totalCount > 0 ? Number((avoidableCount / totalCount).toFixed(3)) : null;

  const reviewedTotal = reviews.length;
  const hurtReviews = reviews.filter((rv) => isHarmfulVerdict(rv.verdict)).length;
  const agreeReviews = reviews.filter((rv) => isAgreementVerdict(rv.verdict)).length;

  const criticalDelayRate =
    reviewedTotal > 0 ? Number((hurtReviews / reviewedTotal).toFixed(3)) : null;
  const reviewAgreementRate =
    reviewedTotal > 0 ? Number((agreeReviews / reviewedTotal).toFixed(3)) : null;
  const reviewCoverage =
    avoidableCount > 0 ? Number(Math.min(1, reviewedTotal / avoidableCount).toFixed(3)) : null;

  const adjustedAvoidableCount = Math.max(0, avoidableCount - hurtReviews);
  const adjustedAvoidableShare =
    totalCount > 0 ? Number((adjustedAvoidableCount / totalCount).toFixed(3)) : null;

  // 6. Estimated Recovery Exposure Cost (ESTIMATED)
  const focusTimeInterrupts = stateCounts.focus_block + stateCounts.quiet_window;
  const estimatedRecoveryCostMinutes = focusTimeInterrupts * config.recoveryMinutesAssumption;

  const broadcastCount = records.filter(
    (r) => r.mentionType === 'channel' || r.mentionType === 'here'
  ).length;
  const teamChannelCostEngineerHours = Number(
    ((broadcastCount * config.recoveryMinutesAssumption) / 60).toFixed(1)
  );

  return {
    totalInterruptions: {
      value: totalCount,
      type: 'OBSERVED',
      description: 'Total unique inbound notification candidates observed in period',
    },
    eligibleWorkingMinutes: {
      value: eligibleWorkingMinutes,
      type: 'DERIVED',
      description: 'Total working-schedule minutes excluding weekends, breaks, and OOO blocks',
    },
    interruptionsByState: {
      value: stateCounts,
      type: 'OBSERVED',
      description: 'Distribution of observed interruptions across inferred focus states',
    },
    interruptionsBySource: {
      value: sourceCounts,
      type: 'OBSERVED',
      description: 'Distribution of observed interruptions by source provider',
    },
    outcomeBreakdown: {
      value: outcomeCounts,
      type: 'SIMULATED',
      description: 'Counterfactual policy delivery decision distribution',
    },
    estimatedAvoidableShare:
      estimatedAvoidableShare !== null
        ? {
            value: estimatedAvoidableShare,
            type: 'SIMULATED',
            description: 'Simulated fraction of interruptions deferred or batched',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Simulated fraction of interruptions deferred or batched',
            reason: 'No interruption records observed in period',
          },
    adjustedAvoidableShare:
      adjustedAvoidableShare !== null
        ? {
            value: adjustedAvoidableShare,
            type: 'DERIVED',
            description: 'Simulated avoidable share excluding user-marked harmful delays',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Simulated avoidable share excluding user-marked harmful delays',
            reason: 'No interruption records observed in period',
          },
    averageDelayMinutes:
      averageDelayVal !== null
        ? {
            value: averageDelayVal,
            type: 'SIMULATED',
            description: 'Average simulated deferral duration for delayed/batched events (minutes)',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Average simulated deferral duration for delayed/batched events (minutes)',
            reason: 'No delayed or batched decisions in period',
          },
    maxDelayMinutes:
      maxDelayVal !== null
        ? {
            value: maxDelayVal,
            type: 'SIMULATED',
            description: 'Maximum simulated deferral duration for delayed/batched events (minutes)',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Maximum simulated deferral duration for delayed/batched events (minutes)',
            reason: 'No delayed or batched decisions in period',
          },
    fragmentationScoreMinutes:
      medianSimulatedGap !== null
        ? {
            value: medianSimulatedGap,
            type: 'SIMULATED',
            description:
              'Median interruption-free eligible working interval under simulated schedule (minutes)',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description:
              'Median interruption-free eligible working interval under simulated schedule (minutes)',
            reason: 'Insufficient eligible working hours or events in period',
          },
    longestProtectedBlockMinutes:
      longestSimulatedGap !== null
        ? {
            value: longestSimulatedGap,
            type: 'SIMULATED',
            description:
              'Longest eligible working interval without simulated deliveries (focus opportunity, not measured productivity)',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Longest eligible working interval without simulated deliveries',
            reason: 'Insufficient eligible working hours or events in period',
          },
    longestObservedGapMinutes:
      longestObservedGap !== null
        ? {
            value: longestObservedGap,
            type: 'OBSERVED',
            description:
              'Longest eligible working interval without observed incoming interruptions',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description:
              'Longest eligible working interval without observed incoming interruptions',
            reason: 'Insufficient eligible working hours or events in period',
          },
    longestSimulatedGapMinutes:
      longestSimulatedGap !== null
        ? {
            value: longestSimulatedGap,
            type: 'SIMULATED',
            description: 'Longest eligible working interval without simulated deliveries',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Longest eligible working interval without simulated deliveries',
            reason: 'Insufficient eligible working hours or events in period',
          },
    estimatedRecoveryCostMinutes: {
      value: estimatedRecoveryCostMinutes,
      type: 'ESTIMATED',
      description: 'Estimated attention residue recovery exposure during focus/quiet states',
      assumptionNote: `Estimated using ${config.recoveryMinutesAssumption}-minute recovery assumption per focus/quiet interruption`,
    },
    criticalDelayRate:
      criticalDelayRate !== null
        ? {
            value: criticalDelayRate,
            type: 'DERIVED',
            description: 'Fraction of reviewed decisions marked as harmful delays',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Fraction of reviewed decisions marked as harmful delays',
            reason: 'No reviewed decisions available',
          },
    reviewAgreementRate:
      reviewAgreementRate !== null
        ? {
            value: reviewAgreementRate,
            type: 'DERIVED',
            description: 'Fraction of reviewed decisions marked as correct/agree',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Fraction of reviewed decisions marked as correct/agree',
            reason: 'No reviewed decisions available',
          },
    reviewCoverage:
      reviewCoverage !== null
        ? {
            value: reviewCoverage,
            type: 'DERIVED',
            description: 'Ratio of reviewed decisions to simulated avoidable decisions',
          }
        : {
            value: null,
            type: 'UNAVAILABLE',
            description: 'Ratio of reviewed decisions to simulated avoidable decisions',
            reason: 'No avoidable decisions in period',
          },
    teamChannelCostEngineerHours: {
      value: teamChannelCostEngineerHours,
      type: 'ESTIMATED',
      description: 'Estimated single-user engineering hours exposed to @channel/@here broadcasts',
      assumptionNote: `Based on ${config.recoveryMinutesAssumption}-minute recovery assumption per broadcast mention`,
    },
  };
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(val);
}
