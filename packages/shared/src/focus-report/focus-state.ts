import { isWithinWorkingSchedule } from './time-model';
import { DerivedCalendarBlock, FocusState, UserSettings } from './types';

export interface FocusStateInferenceOptions {
  contextAvailable?: boolean;
  developerContext?: {
    state: 'EDITING' | 'DEBUGGING' | 'TASK_RUNNING' | 'ACTIVE' | 'IDLE' | 'UNFOCUSED' | 'UNKNOWN';
    isFresh: boolean;
    sourceDeviceName?: string | null;
  } | null;
}

export interface FocusStateInferenceResult {
  state: FocusState;
  reason: string;
  signals: string[];
}

/**
 * Deterministic focus state inference with explicit precedence and explanations.
 * Half-open interval semantics [start, end) are enforced for all calendar blocks.
 *
 * Precedence:
 * 1. ooo: Active Out-of-Office calendar block.
 * 2. non_working_hours: Outside user-local working days/hours or during break periods.
 * 3. meeting: Active meeting calendar block.
 * 4. focus_block: Active focus block calendar event.
 * 5. quiet_window: Observed inactivity >= threshold with no overlapping meeting.
 * 6. unknown: Context explicitly marked unavailable.
 * 7. available: Default working state.
 */
export function inferFocusStateWithReason(
  calendarBlocks: DerivedCalendarBlock[],
  lastActivityAt: string | null,
  timestampIso: string,
  config: UserSettings,
  options: FocusStateInferenceOptions = {}
): FocusStateInferenceResult {
  const targetTime = new Date(timestampIso).getTime();
  if (!Number.isFinite(targetTime)) {
    return {
      state: 'unknown',
      reason: 'Invalid arrival timestamp; context cannot be inferred.',
      signals: ['invalid_timestamp'],
    };
  }

  // 1. Out of Office calendar block
  const activeOoo = calendarBlocks.find((b) => b.kind === 'ooo' && isWithinBlock(targetTime, b));
  if (activeOoo) {
    return {
      state: 'ooo',
      reason: 'Active Out-of-Office calendar block.',
      signals: ['calendar_ooo'],
    };
  }

  // 2. Working schedule (timezone, workingDays, breakPeriods, overnight support)
  const workingDays = config.workingDays ?? [0, 1, 2, 3, 4, 5, 6];
  const inWorkingSchedule = isWithinWorkingSchedule(targetTime, {
    timezone: config.workingHours.tz || 'UTC',
    workingDays,
    workingHours: {
      start: config.workingHours.start,
      end: config.workingHours.end,
    },
    breakPeriods: config.breakPeriods,
  });

  if (!inWorkingSchedule) {
    return {
      state: 'non_working_hours',
      reason:
        'Timestamp falls outside configured working hours, working days, or in a break period.',
      signals: ['working_schedule'],
    };
  }

  // 3. Active Meeting [start, end)
  const activeMeeting = calendarBlocks.find(
    (b) => b.kind === 'meeting' && isWithinBlock(targetTime, b)
  );
  if (activeMeeting) {
    return {
      state: 'meeting',
      reason: 'Active meeting calendar block.',
      signals: ['calendar_meeting'],
    };
  }

  // 4. Active Focus Block [start, end)
  const activeFocusBlock = calendarBlocks.find(
    (b) => b.kind === 'focus_block' && isWithinBlock(targetTime, b)
  );
  if (activeFocusBlock) {
    return {
      state: 'focus_block',
      reason: 'Active focus block calendar event.',
      signals: ['calendar_focus_block'],
    };
  }

  // 4b. Fresh VS Code Developer Context (DEBUGGING / EDITING / TASK_RUNNING)
  // Never overrides OOO, non-working hours, calendar meetings, or explicit focus blocks.
  const devCtx = options.developerContext;
  if (
    devCtx &&
    devCtx.isFresh &&
    (devCtx.state === 'DEBUGGING' || devCtx.state === 'EDITING' || devCtx.state === 'TASK_RUNNING')
  ) {
    return {
      state: 'quiet_window',
      reason: `Fresh VS Code developer context (${devCtx.state}) observed.`,
      signals: [`vscode_context:${devCtx.state}`],
    };
  }

  // 5. Quiet Window (only when lastActivityAt is genuinely observed; never infer from missing signal)
  if (lastActivityAt) {
    const lastActivityTime = new Date(lastActivityAt).getTime();
    if (Number.isFinite(lastActivityTime) && targetTime >= lastActivityTime) {
      const elapsedMinutes = (targetTime - lastActivityTime) / (1000 * 60);
      if (elapsedMinutes >= config.quietWindowThresholdMinutes) {
        const hasRecentMeeting = calendarBlocks.some(
          (b) => b.kind === 'meeting' && b.end > lastActivityAt && b.start < timestampIso
        );
        if (!hasRecentMeeting) {
          return {
            state: 'quiet_window',
            reason: `Observed ${Math.round(elapsedMinutes)} minutes without interruption or meeting overlap.`,
            signals: ['activity_gap'],
          };
        }
      }
    }
  }

  // 6. Unknown / insufficient context
  if (options.contextAvailable === false) {
    return {
      state: 'unknown',
      reason: 'Calendar or activity context is unavailable.',
      signals: ['missing_context'],
    };
  }

  // 7. Default: Available
  return {
    state: 'available',
    reason: 'Within working hours with no active meeting or focus block.',
    signals: ['working_schedule'],
  };
}

export function inferFocusState(
  calendarBlocks: DerivedCalendarBlock[],
  lastActivityAt: string | null,
  timestampIso: string,
  config: UserSettings,
  options: FocusStateInferenceOptions = {}
): FocusState {
  return inferFocusStateWithReason(calendarBlocks, lastActivityAt, timestampIso, config, options)
    .state;
}

function isWithinBlock(targetMs: number, block: DerivedCalendarBlock): boolean {
  const startMs = new Date(block.start).getTime();
  const endMs = new Date(block.end).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return false;
  }
  return targetMs >= startMs && targetMs < endMs;
}
