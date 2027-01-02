import * as vscode from 'vscode';
import { ConnectionUiState } from '../types';

const STATUS_LABELS: Record<ConnectionUiState, { text: string; tooltip: string }> = {
  DISCONNECTED: {
    text: '$(plug) InterruptIQ: Disconnected',
    tooltip: 'Click to connect your InterruptIQ account',
  },
  CONNECTING: {
    text: '$(sync~spin) InterruptIQ: Connecting',
    tooltip: 'Waiting for browser pairing approval...',
  },
  CONNECTED: {
    text: '$(pulse) InterruptIQ: Connected',
    tooltip: 'Connected to InterruptIQ',
  },
  EDITING: {
    text: '$(edit) InterruptIQ: Editing',
    tooltip: 'Sharing minimized editing context',
  },
  DEBUGGING: {
    text: '$(debug-alt) InterruptIQ: Debugging',
    tooltip: 'Sharing active debugging context',
  },
  IDLE: {
    text: '$(clock) InterruptIQ: Idle',
    tooltip: 'VS Code is idle',
  },
  PAUSED: {
    text: '$(debug-pause) InterruptIQ: Paused',
    tooltip: 'Developer context sharing is paused',
  },
  OFFLINE: {
    text: '$(cloud-offline) InterruptIQ: Offline',
    tooltip: 'InterruptIQ backend unreachable; retrying',
  },
  SESSION_EXPIRED: {
    text: '$(warning) InterruptIQ: Session Expired',
    tooltip: 'Device credential expired or revoked; reconnect account',
  },
};

export class InterruptIqStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = 'interruptiq.showContext';
    this.update('DISCONNECTED');
    this.item.show();
  }

  update(state: ConnectionUiState, detail?: string): void {
    const cfg = STATUS_LABELS[state] || STATUS_LABELS.DISCONNECTED;
    this.item.text = cfg.text;
    this.item.tooltip = detail ? `${cfg.tooltip} — ${detail}` : cfg.tooltip;
    this.item.command =
      state === 'DISCONNECTED' || state === 'SESSION_EXPIRED'
        ? 'interruptiq.connectAccount'
        : 'interruptiq.showContext';
  }

  dispose(): void {
    this.item.dispose();
  }
}
