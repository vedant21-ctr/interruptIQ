import { DeveloperContextState } from '../types';

export interface LocalActivitySignals {
  consentGranted: boolean;
  workspaceTrusted: boolean;
  windowFocused: boolean;
  isDebugging: boolean;
  isTaskRunning: boolean;
  recentEditCount: number;
  lastInteractionAt: string | null;
  nowMs?: number;
}

const EDITING_RECENCY_MS = 2 * 60 * 1000;
const ACTIVE_RECENCY_MS = 5 * 60 * 1000;

export function classifyLocalDeveloperContext(signals: LocalActivitySignals): {
  state: DeveloperContextState;
  reason: string;
} {
  if (!signals.consentGranted) {
    return { state: 'UNKNOWN', reason: 'Context sharing is paused or not enabled.' };
  }
  if (!signals.workspaceTrusted) {
    return { state: 'UNKNOWN', reason: 'Workspace is not trusted.' };
  }

  const nowMs = signals.nowMs ?? Date.now();
  const lastMs = signals.lastInteractionAt ? Date.parse(signals.lastInteractionAt) : NaN;
  const elapsedMs = Number.isFinite(lastMs) ? Math.max(0, nowMs - lastMs) : Infinity;

  if (!signals.windowFocused) {
    return {
      state: 'UNFOCUSED',
      reason: 'VS Code window unfocused.',
    };
  }
  if (signals.isDebugging) {
    return { state: 'DEBUGGING', reason: 'Active debug session in focused VS Code window.' };
  }
  if (signals.isTaskRunning) {
    return { state: 'TASK_RUNNING', reason: 'Development task running in focused VS Code window.' };
  }
  if (signals.recentEditCount > 0 && elapsedMs <= EDITING_RECENCY_MS) {
    return { state: 'EDITING', reason: 'Recent editor activity in focused VS Code window.' };
  }
  if (elapsedMs <= ACTIVE_RECENCY_MS) {
    return { state: 'ACTIVE', reason: 'Focused VS Code window with recent interaction.' };
  }
  if (Number.isFinite(lastMs)) {
    return { state: 'IDLE', reason: 'No recent VS Code interaction.' };
  }
  return { state: 'UNKNOWN', reason: 'Insufficient activity signals.' };
}
