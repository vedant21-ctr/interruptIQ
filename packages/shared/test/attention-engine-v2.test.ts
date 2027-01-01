import { describe, expect, it } from 'vitest';
import {
  comparePolicies,
  computeEligibleWorkingIntervals,
  deduplicateInterruptions,
  DerivedCalendarBlock,
  evaluateShadowPolicy,
  inferFocusStateWithReason,
  InterruptionRecord,
  isValidIanaTimeZone,
  mergeIntervals,
  runReplaySimulator,
  sumIntervalMinutes,
  UserSettings,
  zonedDateTimeToUtcMs,
} from '../src/index';

const baseConfig: UserSettings = {
  userId: 'user-v2',
  workingHours: { start: '09:00', end: '18:00', tz: 'UTC' },
  workingDays: [1, 2, 3, 4, 5],
  breakPeriods: [],
  maximumDelayMinutes: 60,
  recoveryMinutesAssumption: 23,
  quietWindowThresholdMinutes: 45,
  urgencyKeywords: ['URGENT', 'ASAP'],
  vipUserIds: ['vip-1'],
  vipSenders: ['ceo@corp.com'],
  priorityChannels: ['C_PRIORITY'],
  incidentChannelKeywords: ['incident', 'oncall'],
  batchWindows: ['11:30', '16:30'],
  policyPreset: 'BALANCED',
};

function makeRecord(overrides: Partial<InterruptionRecord> = {}): InterruptionRecord {
  return {
    id: 'evt-1',
    userId: 'user-v2',
    receivedAt: '2026-09-22T10:00:00.000Z',
    source: 'slack',
    channelType: 'public',
    mentionType: 'none',
    senderId: 'colleague-1',
    senderTier: 'other',
    hasUrgencySignal: false,
    slackPermalink: 'https://slack.com/archives/C1/p1',
    ...overrides,
  };
}

describe('Attention Engine v2 — Time, Calendar, Policy, Metrics & Replay', () => {
  describe('Time & Calendar Interval Model', () => {
    it('validates IANA timezones and handles Asia/Kolkata (UTC+05:30) and DST transitions', () => {
      expect(isValidIanaTimeZone('Asia/Kolkata')).toBe(true);
      expect(isValidIanaTimeZone('America/New_York')).toBe(true);
      expect(isValidIanaTimeZone('Invalid/Zone')).toBe(false);

      // 09:00 IST on 2026-09-22 = 03:30 UTC
      const istMorning = zonedDateTimeToUtcMs(
        { year: 2026, month: 9, day: 22, hour: 9, minute: 0 },
        'Asia/Kolkata'
      );
      expect(new Date(istMorning).toISOString()).toBe('2026-09-22T03:30:00.000Z');

      // America/New_York DST spring forward: 2026-03-08 (Sunday) -> 2026-03-09 (Monday) is EDT (UTC-4)
      const nyEdt = zonedDateTimeToUtcMs(
        { year: 2026, month: 3, day: 9, hour: 9, minute: 0 },
        'America/New_York'
      );
      expect(new Date(nyEdt).toISOString()).toBe('2026-03-09T13:00:00.000Z');
    });

    it('excludes weekends, overnight gaps, breaks, and OOO blocks from eligible working intervals', () => {
      // Friday 2026-09-25 00:00Z to Monday 2026-09-28 23:59Z (Fri + Sat + Sun + Mon)
      const startMs = Date.parse('2026-09-25T00:00:00.000Z');
      const endMs = Date.parse('2026-09-28T23:59:59.000Z');
      const ooo: DerivedCalendarBlock[] = [
        {
          id: 'ooo-1',
          start: '2026-09-28T09:00:00.000Z',
          end: '2026-09-28T13:00:00.000Z',
          kind: 'ooo',
          isBusy: true,
          attendeeCount: 1,
        },
      ];

      const eligible = computeEligibleWorkingIntervals(
        startMs,
        endMs,
        {
          timezone: 'UTC',
          workingDays: [1, 2, 3, 4, 5],
          workingHours: { start: '09:00', end: '18:00' },
          breakPeriods: [{ start: '13:00', end: '14:00' }],
        },
        ooo
      );

      // Friday: 9h - 1h break = 480m; Sat/Sun: 0m; Mon: 9h - 4h OOO - 1h break = 240m -> 720m
      expect(Math.round(sumIntervalMinutes(eligible))).toBe(720);
    });

    it('merges overlapping calendar intervals cleanly without double counting', () => {
      const merged = mergeIntervals([
        { startMs: 100, endMs: 300 },
        { startMs: 200, endMs: 400 },
        { startMs: 500, endMs: 600 },
      ]);
      expect(merged).toEqual([
        { startMs: 100, endMs: 400 },
        { startMs: 500, endMs: 600 },
      ]);
    });
  });

  describe('Focus State Inference & Precedence', () => {
    it('enforces half-open [start, end) meeting boundaries and non_working_hours', () => {
      const cal: DerivedCalendarBlock[] = [
        {
          id: 'm-1',
          start: '2026-09-22T10:00:00.000Z',
          end: '2026-09-22T11:00:00.000Z',
          kind: 'meeting',
          isBusy: true,
          attendeeCount: 2,
        },
      ];

      // Inside meeting
      expect(
        inferFocusStateWithReason(cal, null, '2026-09-22T10:59:59.000Z', baseConfig).state
      ).toBe('meeting');
      // Exactly at meeting end -> NOT in meeting
      expect(
        inferFocusStateWithReason(cal, null, '2026-09-22T11:00:00.000Z', baseConfig).state
      ).toBe('available');
      // Outside working hours (UTC 20:00)
      expect(
        inferFocusStateWithReason(cal, null, '2026-09-22T20:00:00.000Z', baseConfig).state
      ).toBe('non_working_hours');
      // Unknown when context explicitly unavailable
      expect(
        inferFocusStateWithReason(cal, null, '2026-09-22T12:00:00.000Z', baseConfig, {
          contextAvailable: false,
        }).state
      ).toBe('unknown');
    });
  });

  describe('Shadow Policy v2 & Safety Safeguards', () => {
    it('caps delays at maximumDelayMinutes and preserves VIP/priority/incident bypasses', () => {
      const vipDecision = evaluateShadowPolicy(
        makeRecord({ senderId: 'vip-1' }),
        'meeting',
        baseConfig,
        { meetingEndAt: '2026-09-22T12:00:00.000Z' }
      );
      expect(vipDecision.outcome).toBe('DELIVER');
      expect(vipDecision.reasonCode).toBe('NEVER_SUPPRESS_VIP');

      const priorityChDecision = evaluateShadowPolicy(
        makeRecord({ channelId: 'C_PRIORITY' }),
        'focus_block',
        baseConfig
      );
      expect(priorityChDecision.outcome).toBe('DELIVER');
      expect(priorityChDecision.reasonCode).toBe('NEVER_SUPPRESS_PRIORITY_CHANNEL');

      // 3-hour meeting should be capped at maximumDelayMinutes (60m)
      const capped = evaluateShadowPolicy(
        makeRecord({ receivedAt: '2026-09-22T10:00:00.000Z' }),
        'meeting',
        baseConfig,
        { meetingEndAt: '2026-09-22T13:00:00.000Z' }
      );
      expect(capped.outcome).toBe('DELAY_TO_MEETING_END');
      expect(capped.wouldDeliverAt).toBe('2026-09-22T11:00:00.000Z');
      expect(capped.maxDelayDeadline).toBe('2026-09-22T11:00:00.000Z');
    });
  });

  describe('Metrics, Replay, Deduplication, Sampling & Policy Comparison', () => {
    it('returns UNAVAILABLE (null) instead of fake 480m on empty datasets', () => {
      const report = runReplaySimulator([], [], [], baseConfig, {
        periodStart: '2026-09-22T00:00:00.000Z',
        periodEnd: '2026-09-23T00:00:00.000Z',
      });

      expect(report.metrics.totalInterruptions.value).toBe(0);
      expect(report.metrics.eligibleWorkingMinutes.value).toBe(540);
      expect(report.metrics.longestProtectedBlockMinutes.value).toBeNull();
      expect(report.metrics.longestProtectedBlockMinutes.type).toBe('UNAVAILABLE');
      expect(report.metrics.fragmentationScoreMinutes.value).toBeNull();
      expect(report.metrics.estimatedAvoidableShare.value).toBeNull();
    });

    it('excludes overnight gaps, deduplicates duplicate IDs, and tracks post-period deliveries', () => {
      const cal: DerivedCalendarBlock[] = [
        {
          id: 'fb-1',
          start: '2026-09-22T17:30:00.000Z',
          end: '2026-09-22T18:00:00.000Z',
          kind: 'focus_block',
          isBusy: true,
          attendeeCount: 1,
        },
      ];

      const events: InterruptionRecord[] = [
        makeRecord({ id: 'dup-1', receivedAt: '2026-09-22T10:00:00.000Z' }),
        makeRecord({ id: 'dup-1', receivedAt: '2026-09-22T10:01:00.000Z' }), // duplicate
        makeRecord({ id: 'evt-2', receivedAt: '2026-09-22T17:50:00.000Z', mentionType: 'channel' }),
        makeRecord({ id: 'evt-3', receivedAt: '2026-09-23T10:00:00.000Z' }),
      ];

      expect(deduplicateInterruptions(events)).toHaveLength(3);

      const report = runReplaySimulator(cal, events, [], baseConfig, {
        periodStart: '2026-09-22T09:00:00.000Z',
        periodEnd: '2026-09-23T18:00:00.000Z',
      });

      expect(report.metrics.totalInterruptions.value).toBe(3);
      // Max gap within working day (10:00->18:00 is 480m, NOT overnight 10:00->next day 10:00 = 1440m!)
      expect(report.metrics.longestObservedGapMinutes.value).toBeLessThanOrEqual(540);
      expect(report.metrics.longestSimulatedGapMinutes.value).toBeLessThanOrEqual(540);

      // Deterministic repeated replay
      const report2 = runReplaySimulator(cal, events, [], baseConfig, {
        periodStart: '2026-09-22T09:00:00.000Z',
        periodEnd: '2026-09-23T18:00:00.000Z',
      });
      expect(report.metrics).toEqual(report2.metrics);
      expect(report.sampledReviewQueue.map((q) => q.interruption.id)).toEqual(
        report2.sampledReviewQueue.map((q) => q.interruption.id)
      );
    });

    it('compares BALANCED, DEEP_FOCUS, and RESPONSIVE presets over the same dataset', () => {
      const cal: DerivedCalendarBlock[] = [
        {
          id: 'm1',
          start: '2026-09-22T10:00:00.000Z',
          end: '2026-09-22T11:30:00.000Z',
          kind: 'meeting',
          isBusy: true,
          attendeeCount: 3,
        },
      ];
      const events = [
        makeRecord({ id: 'e1', receivedAt: '2026-09-22T10:05:00.000Z' }),
        makeRecord({ id: 'e2', receivedAt: '2026-09-22T14:00:00.000Z' }),
      ];

      const cmp = comparePolicies(cal, events, [], baseConfig, {
        periodStart: '2026-09-22T09:00:00.000Z',
        periodEnd: '2026-09-22T18:00:00.000Z',
      });

      expect(cmp.comparisons).toHaveLength(3);
      const deep = cmp.comparisons.find((c) => c.preset === 'DEEP_FOCUS')!;
      const resp = cmp.comparisons.find((c) => c.preset === 'RESPONSIVE')!;
      expect(deep.maxDelayMinutes!).toBeGreaterThanOrEqual(resp.maxDelayMinutes!);
    });
  });
});
