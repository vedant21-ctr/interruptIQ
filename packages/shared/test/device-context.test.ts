import { describe, expect, it } from 'vitest';
import {
  aggregateDeviceContexts,
  classifyDeveloperActivity,
  DerivedCalendarBlock,
  DEVICE_CONTEXT_STALE_MS,
  evaluateShadowPolicy,
  inferFocusStateWithReason,
  InterruptionRecord,
  runReplaySimulator,
  UserSettings,
} from '../src';

const SETTINGS: UserSettings = {
  userId: 'u-1',
  workingHours: { start: '09:00', end: '18:00', tz: 'UTC' },
  workingDays: [1, 2, 3, 4, 5],
  preferredFocusMinutes: 90,
  maximumDelayMinutes: 60,
  recoveryMinutesAssumption: 10,
  quietWindowThresholdMinutes: 45,
  urgencyKeywords: ['URGENT', 'ASAP', 'CRITICAL'],
  vipUserIds: [],
  vipSenders: [],
  incidentChannelKeywords: ['incident', 'oncall'],
  batchWindows: ['11:30', '16:30'],
  policyPreset: 'BALANCED',
};

describe('Phase 10C: VS Code Developer Context Classification & Attention Engine Integration', () => {
  it('classifies local developer signals deterministically and respects consent & trust', () => {
    const now = Date.parse('2026-06-15T10:00:00.000Z');

    expect(
      classifyDeveloperActivity({
        consentGranted: false,
        workspaceTrusted: true,
        windowFocused: true,
        isDebugging: true,
        isTaskRunning: false,
        recentEditCount: 5,
        lastInteractionAt: new Date(now - 5000).toISOString(),
        nowMs: now,
      }).state
    ).toBe('UNKNOWN');

    expect(
      classifyDeveloperActivity({
        consentGranted: true,
        workspaceTrusted: false,
        windowFocused: true,
        isDebugging: false,
        isTaskRunning: false,
        recentEditCount: 5,
        lastInteractionAt: new Date(now - 5000).toISOString(),
        nowMs: now,
      }).state
    ).toBe('UNKNOWN');

    expect(
      classifyDeveloperActivity({
        consentGranted: true,
        workspaceTrusted: true,
        windowFocused: true,
        isDebugging: true,
        isTaskRunning: true,
        recentEditCount: 5,
        lastInteractionAt: new Date(now - 5000).toISOString(),
        nowMs: now,
      }).state
    ).toBe('DEBUGGING');

    expect(
      classifyDeveloperActivity({
        consentGranted: true,
        workspaceTrusted: true,
        windowFocused: true,
        isDebugging: false,
        isTaskRunning: false,
        recentEditCount: 3,
        lastInteractionAt: new Date(now - 10_000).toISOString(),
        nowMs: now,
      }).state
    ).toBe('EDITING');

    expect(
      classifyDeveloperActivity({
        consentGranted: true,
        workspaceTrusted: true,
        windowFocused: false,
        isDebugging: true,
        isTaskRunning: false,
        recentEditCount: 3,
        lastInteractionAt: new Date(now - 10_000).toISOString(),
        nowMs: now,
      }).state
    ).toBe('UNFOCUSED');
  });

  it('aggregates multiple devices, ignores stale/paused devices, and enforces meeting/OOO precedence', () => {
    const now = Date.parse('2026-06-15T10:30:00.000Z'); // Monday during working hours
    const agg = aggregateDeviceContexts(
      [
        {
          deviceId: 'd1',
          deviceName: 'MacBook Pro',
          status: 'ACTIVE',
          contextState: 'DEBUGGING',
          lastHeartbeatAt: new Date(now - 30_000),
        },
        {
          deviceId: 'd2',
          deviceName: 'Old Desktop',
          status: 'ACTIVE',
          contextState: 'EDITING',
          lastHeartbeatAt: new Date(now - DEVICE_CONTEXT_STALE_MS - 10_000),
        },
        {
          deviceId: 'd3',
          deviceName: 'Paused Laptop',
          status: 'PAUSED',
          contextState: 'DEBUGGING',
          lastHeartbeatAt: new Date(now - 5_000),
        },
      ],
      now
    );

    expect(agg.isFresh).toBe(true);
    expect(agg.state).toBe('DEBUGGING');
    expect(agg.freshDeviceCount).toBe(1);
    expect(agg.sourceDeviceName).toBe('MacBook Pro');

    // Fresh DEBUGGING protects low-priority notifications when no meeting/OOO is active
    const devState = inferFocusStateWithReason([], null, new Date(now).toISOString(), SETTINGS, {
      developerContext: agg,
    });
    expect(devState.state).toBe('quiet_window');
    expect(devState.signals).toContain('vscode_context:DEBUGGING');

    // Meeting precedence: active meeting overrides VS Code DEBUGGING
    const meeting: DerivedCalendarBlock[] = [
      {
        id: 'm1',
        start: '2026-06-15T10:00:00.000Z',
        end: '2026-06-15T11:00:00.000Z',
        kind: 'meeting',
        isBusy: true,
        attendeeCount: 3,
      },
    ];
    const meetingState = inferFocusStateWithReason(
      meeting,
      null,
      new Date(now).toISOString(),
      SETTINGS,
      { developerContext: agg }
    );
    expect(meetingState.state).toBe('meeting');

    // OOO precedence: OOO overrides VS Code DEBUGGING
    const ooo: DerivedCalendarBlock[] = [
      {
        id: 'o1',
        start: '2026-06-15T00:00:00.000Z',
        end: '2026-06-16T00:00:00.000Z',
        kind: 'ooo',
        isBusy: true,
        attendeeCount: 1,
      },
    ];
    expect(
      inferFocusStateWithReason(ooo, null, new Date(now).toISOString(), SETTINGS, {
        developerContext: agg,
      }).state
    ).toBe('ooo');
  });

  it('produces VSCODE_DEBUGGING_PROTECTED decisions, preserves critical safeguards & max delay, and supports replay', () => {
    const nowIso = '2026-06-15T10:30:00.000Z';
    const routine: InterruptionRecord = {
      id: 'int-1',
      userId: 'u-1',
      receivedAt: nowIso,
      source: 'slack',
      channelType: 'public',
      mentionType: 'none',
      senderId: 'colleague',
      senderTier: 'other',
      hasUrgencySignal: false,
      slackPermalink: 'https://slack.com/archives/C1/p1',
      developerContext: { state: 'DEBUGGING', isFresh: true, sourceDeviceName: 'MacBook Pro' },
    };

    const decision = evaluateShadowPolicy(routine, 'quiet_window', SETTINGS, {
      developerContext: routine.developerContext,
    });
    expect(decision.outcome).toBe('DELAY_TO_BOUNDARY');
    expect(decision.reasonCode).toBe('VSCODE_DEBUGGING_PROTECTED');
    expect(Date.parse(decision.wouldDeliverAt) - Date.parse(nowIso)).toBeLessThanOrEqual(
      SETTINGS.maximumDelayMinutes * 60_000
    );

    // Critical incident safeguard still delivers immediately during DEBUGGING
    const incident: InterruptionRecord = {
      ...routine,
      id: 'int-2',
      isIncidentChannel: true,
      hasUrgencySignal: true,
    };
    const incidentDecision = evaluateShadowPolicy(incident, 'quiet_window', SETTINGS, {
      developerContext: routine.developerContext,
    });
    expect(incidentDecision.outcome).toBe('DELIVER');
    expect(incidentDecision.reasonCode).toBe('NEVER_SUPPRESS_INCIDENT');

    // Replay preserves historical developerContext without leaking into events without it
    const report = runReplaySimulator(
      [],
      [
        routine,
        {
          ...routine,
          id: 'int-3',
          receivedAt: '2026-06-15T10:35:00.000Z',
          developerContext: undefined,
        },
      ],
      [],
      SETTINGS
    );
    const item1 = report.sampledReviewQueue.find((q) => q.interruption.id === 'int-1');
    const item3 = report.immediateSampleQueue.find((q) => q.interruption.id === 'int-3');
    expect(item1?.decision.reasonCode).toBe('VSCODE_DEBUGGING_PROTECTED');
    expect(item3?.decision.reasonCode).toBe('STATE_AVAILABLE');
  });
});
