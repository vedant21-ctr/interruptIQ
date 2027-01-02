export type DeveloperContextState =
  'EDITING' | 'DEBUGGING' | 'TASK_RUNNING' | 'ACTIVE' | 'IDLE' | 'UNFOCUSED' | 'UNKNOWN';

export type ConnectionUiState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'EDITING'
  | 'DEBUGGING'
  | 'IDLE'
  | 'PAUSED'
  | 'OFFLINE'
  | 'SESSION_EXPIRED';

export interface DeviceCredentials {
  deviceId: string;
  deviceToken: string;
  deviceName: string;
  expiresAt: string;
}

export interface PairingChallengeResponse {
  challengeCode: string;
  pollingSecret: string;
  verificationUrl: string;
  expiresAt: string;
}

export interface PairingCompleteResponse {
  status: 'PENDING' | 'COMPLETED';
  deviceId?: string;
  deviceName?: string;
  deviceToken?: string;
  scopes?: string[];
  expiresAt?: string;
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

export interface DeviceStateResponse {
  device: {
    id: string;
    deviceName: string;
    status: string;
    currentContext: string | null;
    lastHeartbeatAt: string | null;
    expiresAt: string;
  };
  activeFocusSession: {
    id: string;
    label: string;
    plannedMinutes: number;
    startedAt: string;
    plannedEndAt: string;
  } | null;
  privacy: {
    integrationCollectionEnabled: boolean;
    vscodeContextSharingEnabled: boolean;
  };
}
