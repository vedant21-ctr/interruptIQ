export type DeveloperContextState =
  'EDITING' | 'DEBUGGING' | 'TASK_RUNNING' | 'ACTIVE' | 'IDLE' | 'UNFOCUSED' | 'UNKNOWN';

export type DeviceScope = 'context:write' | 'focus:read' | 'focus:write';

export const ALLOWED_DEVICE_SCOPES: readonly DeviceScope[] = [
  'context:write',
  'focus:read',
  'focus:write',
] as const;

export const DEVICE_CONTEXT_STALE_MS = 3 * 60 * 1000; // 3 minutes

export interface DeveloperActivitySignals {
  consentGranted: boolean;
  workspaceTrusted: boolean;
  windowFocused: boolean;
  isDebugging: boolean;
  isTaskRunning: boolean;
  recentEditCount: number;
  lastInteractionAt: string | null;
  nowMs?: number;
}

export interface DeveloperActivityClassification {
  state: DeveloperContextState;
  reason: string;
}

export interface DeviceHeartbeatPayload {
  contextState: DeveloperContextState;
  windowFocused: boolean;
  isDebugging: boolean;
  isTaskRunning: boolean;
  recentEditCount: number;
  lastInteractionAt: string | null;
  sequence: number;
  clientTimestamp: string;
  extensionVersion: string;
}

export interface DeviceContextSnapshotInput {
  deviceId: string;
  deviceName: string;
  status: string;
  contextState: DeveloperContextState | string | null;
  lastHeartbeatAt: Date | string | null;
}

export interface AggregatedDeveloperContext {
  state: DeveloperContextState;
  isFresh: boolean;
  activeDeviceCount: number;
  freshDeviceCount: number;
  lastHeartbeatAt: string | null;
  sourceDeviceName: string | null;
}

const EDITING_RECENCY_MS = 2 * 60 * 1000; // 2 minutes
const ACTIVE_RECENCY_MS = 5 * 60 * 1000; // 5 minutes

const CONTEXT_PRIORITY: Record<DeveloperContextState, number> = {
  DEBUGGING: 6,
  TASK_RUNNING: 5,
  EDITING: 4,
  ACTIVE: 3,
  IDLE: 2,
  UNFOCUSED: 1,
  UNKNOWN: 0,
};

export function classifyDeveloperActivity(
  signals: DeveloperActivitySignals
): DeveloperActivityClassification {
  if (!signals.consentGranted) {
    return { state: 'UNKNOWN', reason: 'Developer context sharing is not enabled.' };
  }
  if (!signals.workspaceTrusted) {
    return { state: 'UNKNOWN', reason: 'VS Code workspace is untrusted.' };
  }

  const nowMs = signals.nowMs ?? Date.now();
  const lastMs = signals.lastInteractionAt ? Date.parse(signals.lastInteractionAt) : NaN;
  const elapsedMs = Number.isFinite(lastMs) ? Math.max(0, nowMs - lastMs) : Infinity;

  if (!signals.windowFocused) {
    return {
      state: 'UNFOCUSED',
      reason: 'VS Code window is unfocused; user may be active elsewhere.',
    };
  }

  if (signals.isDebugging) {
    return {
      state: 'DEBUGGING',
      reason: 'Active debug session in focused VS Code window.',
    };
  }

  if (signals.isTaskRunning) {
    return {
      state: 'TASK_RUNNING',
      reason: 'Development task running in focused VS Code window.',
    };
  }

  if (signals.recentEditCount > 0 && elapsedMs <= EDITING_RECENCY_MS) {
    return {
      state: 'EDITING',
      reason: 'Recent editor activity in focused VS Code window.',
    };
  }

  if (elapsedMs <= ACTIVE_RECENCY_MS) {
    return {
      state: 'ACTIVE',
      reason: 'Focused VS Code window with recent interaction.',
    };
  }

  if (Number.isFinite(lastMs)) {
    return {
      state: 'IDLE',
      reason: 'No recent VS Code interaction within active threshold.',
    };
  }

  return {
    state: 'UNKNOWN',
    reason: 'Insufficient VS Code activity signals.',
  };
}

export function normalizeDeveloperContextState(raw: unknown): DeveloperContextState {
  if (typeof raw !== 'string') return 'UNKNOWN';
  const upper = raw.toUpperCase();
  if (upper in CONTEXT_PRIORITY) {
    return upper as DeveloperContextState;
  }
  return 'UNKNOWN';
}

export function aggregateDeviceContexts(
  devices: DeviceContextSnapshotInput[],
  referenceTimeMs: number = Date.now(),
  staleMs: number = DEVICE_CONTEXT_STALE_MS
): AggregatedDeveloperContext {
  const activeDevices = devices.filter((d) => d.status.toUpperCase() === 'ACTIVE');
  const freshDevices = activeDevices.filter((d) => {
    if (!d.lastHeartbeatAt) return false;
    const hbMs =
      d.lastHeartbeatAt instanceof Date
        ? d.lastHeartbeatAt.getTime()
        : Date.parse(d.lastHeartbeatAt);
    return Number.isFinite(hbMs) && hbMs <= referenceTimeMs && referenceTimeMs - hbMs <= staleMs;
  });

  if (freshDevices.length === 0) {
    return {
      state: 'UNKNOWN',
      isFresh: false,
      activeDeviceCount: activeDevices.length,
      freshDeviceCount: 0,
      lastHeartbeatAt: null,
      sourceDeviceName: null,
    };
  }

  let best = freshDevices[0];
  let bestState = normalizeDeveloperContextState(best.contextState);

  for (const d of freshDevices.slice(1)) {
    const candidateState = normalizeDeveloperContextState(d.contextState);
    if (CONTEXT_PRIORITY[candidateState] > CONTEXT_PRIORITY[bestState]) {
      best = d;
      bestState = candidateState;
    }
  }

  const bestHb =
    best.lastHeartbeatAt instanceof Date
      ? best.lastHeartbeatAt.toISOString()
      : best.lastHeartbeatAt;

  return {
    state: bestState,
    isFresh: bestState !== 'UNKNOWN',
    activeDeviceCount: activeDevices.length,
    freshDeviceCount: freshDevices.length,
    lastHeartbeatAt: bestHb ?? null,
    sourceDeviceName: best.deviceName,
  };
}
