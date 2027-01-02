import { classifyLocalDeveloperContext } from './classifier';
import { DeveloperContextState } from '../types';

export interface ActivitySnapshot {
  contextState: DeveloperContextState;
  reason: string;
  windowFocused: boolean;
  isDebugging: boolean;
  isTaskRunning: boolean;
  recentEditCount: number;
  lastInteractionAt: string | null;
}

/**
 * Tracks ONLY minimal non-sensitive VS Code metadata:
 * window focus, aggregate edit counter (never document text/paths/keystrokes),
 * active debug sessions, active tasks, and workspace trust.
 */
export class ActivityTracker {
  private windowFocused = true;
  private workspaceTrusted = true;
  private consentGranted = false;
  private activeDebugSessions = 0;
  private activeTasks = 0;
  private recentEditCount = 0;
  private lastInteractionAt: string | null = null;
  private readonly listeners = new Set<(snapshot: ActivitySnapshot) => void>();

  constructor(initial?: {
    windowFocused?: boolean;
    workspaceTrusted?: boolean;
    consentGranted?: boolean;
  }) {
    if (initial?.windowFocused !== undefined) this.windowFocused = initial.windowFocused;
    if (initial?.workspaceTrusted !== undefined) this.workspaceTrusted = initial.workspaceTrusted;
    if (initial?.consentGranted !== undefined) this.consentGranted = initial.consentGranted;
  }

  onChange(listener: (snapshot: ActivitySnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  setConsentGranted(granted: boolean): void {
    this.consentGranted = granted;
    this.emit();
  }

  setWorkspaceTrusted(trusted: boolean): void {
    this.workspaceTrusted = trusted;
    this.emit();
  }

  recordWindowFocus(focused: boolean, nowIso: string = new Date().toISOString()): void {
    this.windowFocused = focused;
    if (focused) {
      this.lastInteractionAt = nowIso;
    }
    this.emit();
  }

  recordEditorInteraction(isEdit: boolean, nowIso: string = new Date().toISOString()): void {
    this.lastInteractionAt = nowIso;
    if (isEdit) {
      this.recentEditCount += 1;
    }
    this.emit();
  }

  recordDebugStart(): void {
    this.activeDebugSessions += 1;
    this.lastInteractionAt = new Date().toISOString();
    this.emit();
  }

  recordDebugEnd(): void {
    this.activeDebugSessions = Math.max(0, this.activeDebugSessions - 1);
    this.emit();
  }

  recordTaskStart(): void {
    this.activeTasks += 1;
    this.lastInteractionAt = new Date().toISOString();
    this.emit();
  }

  recordTaskEnd(): void {
    this.activeTasks = Math.max(0, this.activeTasks - 1);
    this.emit();
  }

  consumeEditCount(): number {
    const count = this.recentEditCount;
    this.recentEditCount = 0;
    return count;
  }

  getSnapshot(nowMs: number = Date.now()): ActivitySnapshot {
    const isDebugging = this.activeDebugSessions > 0;
    const isTaskRunning = this.activeTasks > 0;
    const { state, reason } = classifyLocalDeveloperContext({
      consentGranted: this.consentGranted,
      workspaceTrusted: this.workspaceTrusted,
      windowFocused: this.windowFocused,
      isDebugging,
      isTaskRunning,
      recentEditCount: this.recentEditCount,
      lastInteractionAt: this.lastInteractionAt,
      nowMs,
    });

    return {
      contextState: state,
      reason,
      windowFocused: this.windowFocused,
      isDebugging,
      isTaskRunning,
      recentEditCount: this.recentEditCount,
      lastInteractionAt: this.lastInteractionAt,
    };
  }
}
