import { ApiClientError, InterruptIqApiClient } from '../api/client';
import { DeviceSecretStorage } from '../storage/secretStorage';
import { ActivityTracker } from './activityTracker';
import { ConnectionUiState, DeveloperContextState } from '../types';

export interface HeartbeatServiceOptions {
  extensionVersion: string;
  intervalMs: number;
  onStatusChange?: (status: ConnectionUiState, detail?: string) => void;
}

export class HeartbeatService {
  private timer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private paused = false;
  private disposed = false;
  private sequence = 0;
  private backoffMs = 2000;
  private lastSentState: DeveloperContextState | null = null;
  private unsubscribeTracker: (() => void) | null = null;

  constructor(
    private readonly client: InterruptIqApiClient,
    private readonly storage: DeviceSecretStorage,
    private readonly tracker: ActivityTracker,
    private readonly options: HeartbeatServiceOptions
  ) {}

  start(): void {
    if (this.disposed) return;
    this.stopTimers();

    this.unsubscribeTracker = this.tracker.onChange((snap) => {
      if (this.paused || this.disposed) return;
      if (snap.contextState !== this.lastSentState && snap.contextState !== 'UNKNOWN') {
        void this.sendHeartbeatOnce();
      } else {
        this.emitContextStatus(snap.contextState);
      }
    });

    this.timer = setInterval(() => {
      if (!this.paused && !this.disposed) {
        void this.sendHeartbeatOnce();
      }
    }, this.options.intervalMs);

    void this.sendHeartbeatOnce();
  }

  pause(): void {
    this.paused = true;
    this.options.onStatusChange?.('PAUSED', 'Context sharing paused');
  }

  resume(): void {
    this.paused = false;
    void this.sendHeartbeatOnce();
  }

  isPaused(): boolean {
    return this.paused;
  }

  private emitContextStatus(state: DeveloperContextState): void {
    if (this.paused) {
      this.options.onStatusChange?.('PAUSED');
      return;
    }
    if (state === 'DEBUGGING') {
      this.options.onStatusChange?.('DEBUGGING');
    } else if (state === 'EDITING' || state === 'TASK_RUNNING') {
      this.options.onStatusChange?.('EDITING');
    } else if (state === 'IDLE') {
      this.options.onStatusChange?.('IDLE');
    } else {
      this.options.onStatusChange?.('CONNECTED');
    }
  }

  async sendHeartbeatOnce(): Promise<boolean> {
    if (this.paused || this.disposed) return false;

    const creds = await this.storage.getCredentials();
    if (!creds) {
      this.options.onStatusChange?.('DISCONNECTED');
      return false;
    }

    const snap = this.tracker.getSnapshot();
    const editCount = this.tracker.consumeEditCount();
    this.sequence += 1;

    try {
      await this.client.sendHeartbeat(creds.deviceToken, {
        contextState: snap.contextState,
        windowFocused: snap.windowFocused,
        isDebugging: snap.isDebugging,
        isTaskRunning: snap.isTaskRunning,
        recentEditCount: editCount,
        lastInteractionAt: snap.lastInteractionAt,
        sequence: this.sequence,
        clientTimestamp: new Date().toISOString(),
        extensionVersion: this.options.extensionVersion,
      });

      this.backoffMs = 2000;
      this.lastSentState = snap.contextState;
      this.emitContextStatus(snap.contextState);
      return true;
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'UNAUTHORIZED') {
          await this.storage.clearCredentials();
          this.stopTimers();
          this.options.onStatusChange?.('SESSION_EXPIRED', err.message);
          return false;
        }
        if (err.code === 'FORBIDDEN') {
          this.paused = true;
          this.options.onStatusChange?.('PAUSED', err.message);
          return false;
        }
        if (err.code === 'RATE_LIMITED') {
          this.scheduleRetry((err.retryAfterSeconds ?? 30) * 1000);
          return false;
        }
        if (err.code === 'NETWORK') {
          this.options.onStatusChange?.('OFFLINE', 'Backend unreachable; retrying with backoff');
          const jitter = Math.floor(Math.random() * 1000);
          this.scheduleRetry(this.backoffMs + jitter);
          this.backoffMs = Math.min(this.backoffMs * 2, 60_000);
          return false;
        }
      }
      this.options.onStatusChange?.('OFFLINE', 'Heartbeat failed');
      return false;
    }
  }

  private scheduleRetry(delayMs: number): void {
    if (this.retryTimer || this.disposed || this.paused) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.paused && !this.disposed) {
        void this.sendHeartbeatOnce();
      }
    }, delayMs);
  }

  private stopTimers(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.unsubscribeTracker) {
      this.unsubscribeTracker();
      this.unsubscribeTracker = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopTimers();
  }
}
