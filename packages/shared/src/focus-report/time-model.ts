import { BreakPeriod, DerivedCalendarBlock } from './types';

export interface HalfOpenInterval {
  startMs: number;
  endMs: number;
}

export interface ZonedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekday: number; // 0 (Sun) - 6 (Sat)
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function isValidIanaTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function parseHm(hm: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hm);
  if (!match) {
    throw new Error(`Invalid HH:mm time string: "${hm}"`);
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function getZonedParts(epochMs: number, timeZone: string): ZonedDateParts {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = fmt.formatToParts(new Date(epochMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday: WEEKDAY_MAP[map.weekday] ?? 0,
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/**
 * Converts a local wall-clock date/time in `timeZone` to UTC epoch ms.
 * Handles DST transitions deterministically via two-pass offset convergence.
 */
export function zonedDateTimeToUtcMs(
  local: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second?: number;
  },
  timeZone: string
): number {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const targetAsUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second ?? 0
  );

  // Pass 1: estimate offset at targetAsUtc
  let guess = targetAsUtc;
  for (let i = 0; i < 3; i++) {
    const p = getZonedParts(guess, tz);
    const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = targetAsUtc - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function addDaysToYmd(
  year: number,
  month: number,
  day: number,
  deltaDays: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Merges overlapping or adjacent half-open intervals [startMs, endMs).
 */
export function mergeIntervals(intervals: HalfOpenInterval[]): HalfOpenInterval[] {
  const valid = intervals
    .filter(
      (iv) => Number.isFinite(iv.startMs) && Number.isFinite(iv.endMs) && iv.endMs > iv.startMs
    )
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  if (valid.length === 0) return [];
  const merged: HalfOpenInterval[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.startMs <= prev.endMs) {
      prev.endMs = Math.max(prev.endMs, curr.endMs);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function subtractIntervals(
  base: HalfOpenInterval[],
  subtractions: HalfOpenInterval[]
): HalfOpenInterval[] {
  let result = mergeIntervals(base);
  const subs = mergeIntervals(subtractions);

  for (const sub of subs) {
    const next: HalfOpenInterval[] = [];
    for (const iv of result) {
      if (sub.endMs <= iv.startMs || sub.startMs >= iv.endMs) {
        next.push(iv);
      } else {
        if (sub.startMs > iv.startMs) {
          next.push({ startMs: iv.startMs, endMs: sub.startMs });
        }
        if (sub.endMs < iv.endMs) {
          next.push({ startMs: sub.endMs, endMs: iv.endMs });
        }
      }
    }
    result = next;
  }
  return result;
}

export function sumIntervalMinutes(intervals: HalfOpenInterval[]): number {
  return intervals.reduce((acc, iv) => acc + Math.max(0, iv.endMs - iv.startMs) / 60000, 0);
}

export interface WorkingScheduleConfig {
  timezone: string;
  workingDays: number[];
  workingHours: { start: string; end: string };
  breakPeriods?: BreakPeriod[];
}

export function isWithinWorkingSchedule(
  timestampMs: number,
  schedule: WorkingScheduleConfig
): boolean {
  const tz = isValidIanaTimeZone(schedule.timezone) ? schedule.timezone : 'UTC';
  const parts = getZonedParts(timestampMs, tz);
  const { hour: startH, minute: startM } = parseHm(schedule.workingHours.start);
  const { hour: endH, minute: endM } = parseHm(schedule.workingHours.end);

  const curMin = parts.hour * 60 + parts.minute;
  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;

  let inWorkingShift = false;
  if (startMin <= endMin) {
    inWorkingShift =
      schedule.workingDays.includes(parts.weekday) && curMin >= startMin && curMin < endMin;
  } else {
    // Overnight working schedule (e.g. 22:00 - 06:00)
    const prevWeekday = (parts.weekday + 6) % 7;
    const inEveningPart = schedule.workingDays.includes(parts.weekday) && curMin >= startMin;
    const inMorningPart = schedule.workingDays.includes(prevWeekday) && curMin < endMin;
    inWorkingShift = inEveningPart || inMorningPart;
  }

  if (!inWorkingShift) return false;

  // Exclude configured break periods
  for (const brk of schedule.breakPeriods || []) {
    const { hour: bStartH, minute: bStartM } = parseHm(brk.start);
    const { hour: bEndH, minute: bEndM } = parseHm(brk.end);
    const bStartMin = bStartH * 60 + bStartM;
    const bEndMin = bEndH * 60 + bEndM;
    if (bStartMin <= bEndMin) {
      if (curMin >= bStartMin && curMin < bEndMin) return false;
    } else {
      if (curMin >= bStartMin || curMin < bEndMin) return false;
    }
  }

  return true;
}

/**
 * Generates merged eligible working-hour half-open intervals [startMs, endMs)
 * for the requested period, respecting timezone, workingDays, DST, overnight shifts,
 * breakPeriods, and subtracting OOO calendar blocks.
 */
export function computeEligibleWorkingIntervals(
  periodStartMs: number,
  periodEndMs: number,
  schedule: WorkingScheduleConfig,
  calendarBlocks: DerivedCalendarBlock[] = []
): HalfOpenInterval[] {
  if (
    !Number.isFinite(periodStartMs) ||
    !Number.isFinite(periodEndMs) ||
    periodEndMs <= periodStartMs
  ) {
    return [];
  }

  const tz = isValidIanaTimeZone(schedule.timezone) ? schedule.timezone : 'UTC';
  const { hour: startH, minute: startM } = parseHm(schedule.workingHours.start);
  const { hour: endH, minute: endM } = parseHm(schedule.workingHours.end);
  const isOvernight = startH * 60 + startM > endH * 60 + endM;

  const startParts = getZonedParts(periodStartMs, tz);
  const endParts = getZonedParts(periodEndMs, tz);

  // Iterate from 1 day before startParts to 1 day after endParts to cover overnight/timezone boundaries
  let cur = addDaysToYmd(startParts.year, startParts.month, startParts.day, -1);
  const endYmd = addDaysToYmd(endParts.year, endParts.month, endParts.day, 1);

  const rawWorking: HalfOpenInterval[] = [];
  const rawBreaks: HalfOpenInterval[] = [];

  for (let guard = 0; guard < 400; guard++) {
    const dayStartGuess = zonedDateTimeToUtcMs(
      { year: cur.year, month: cur.month, day: cur.day, hour: 12, minute: 0 },
      tz
    );
    const weekday = getZonedParts(dayStartGuess, tz).weekday;

    if (schedule.workingDays.includes(weekday)) {
      const shiftStartMs = zonedDateTimeToUtcMs(
        { year: cur.year, month: cur.month, day: cur.day, hour: startH, minute: startM },
        tz
      );
      const endDay = isOvernight ? addDaysToYmd(cur.year, cur.month, cur.day, 1) : cur;
      const shiftEndMs = zonedDateTimeToUtcMs(
        { year: endDay.year, month: endDay.month, day: endDay.day, hour: endH, minute: endM },
        tz
      );

      const clippedStart = Math.max(periodStartMs, shiftStartMs);
      const clippedEnd = Math.min(periodEndMs, shiftEndMs);
      if (clippedEnd > clippedStart) {
        rawWorking.push({ startMs: clippedStart, endMs: clippedEnd });
      }

      for (const brk of schedule.breakPeriods || []) {
        const { hour: bsH, minute: bsM } = parseHm(brk.start);
        const { hour: beH, minute: beM } = parseHm(brk.end);
        const brkStartMs = zonedDateTimeToUtcMs(
          { year: cur.year, month: cur.month, day: cur.day, hour: bsH, minute: bsM },
          tz
        );
        const brkEndDay =
          bsH * 60 + bsM > beH * 60 + beM ? addDaysToYmd(cur.year, cur.month, cur.day, 1) : cur;
        const brkEndMs = zonedDateTimeToUtcMs(
          {
            year: brkEndDay.year,
            month: brkEndDay.month,
            day: brkEndDay.day,
            hour: beH,
            minute: beM,
          },
          tz
        );
        if (brkEndMs > brkStartMs) {
          rawBreaks.push({ startMs: brkStartMs, endMs: brkEndMs });
        }
      }
    }

    if (cur.year === endYmd.year && cur.month === endYmd.month && cur.day === endYmd.day) {
      break;
    }
    cur = addDaysToYmd(cur.year, cur.month, cur.day, 1);
  }

  const oooBlocks: HalfOpenInterval[] = calendarBlocks
    .filter((b) => b.kind === 'ooo')
    .map((b) => ({
      startMs: new Date(b.start).getTime(),
      endMs: new Date(b.end).getTime(),
    }));

  return subtractIntervals(rawWorking, [...rawBreaks, ...oooBlocks]);
}
