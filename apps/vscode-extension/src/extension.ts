import * as vscode from 'vscode';
import { InterruptIqApiClient } from './api/client';
import { PairingManager } from './authentication/pairingManager';
import { registerCommands } from './commands';
import { ActivityTracker } from './context/activityTracker';
import { HeartbeatService } from './context/heartbeatService';
import { DeviceSecretStorage } from './storage/secretStorage';
import { InterruptIqStatusBar } from './ui/statusBar';

let activeHeartbeatService: HeartbeatService | null = null;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const extVersion = String(context.extension.packageJSON?.version || '0.1.0');
  const config = vscode.workspace.getConfiguration('interruptiq');

  const apiBaseUrl = config.get<string>('apiBaseUrl') || 'http://localhost:3001';
  const webBaseUrl = config.get<string>('serverUrl') || 'https://app.interruptiq.dev';
  const intervalSeconds = Math.max(
    15,
    Math.min(300, config.get<number>('heartbeatIntervalSeconds') || 30)
  );
  const shareEnabled = Boolean(config.get<boolean>('shareContextEnabled'));

  const client = new InterruptIqApiClient(apiBaseUrl);
  const storage = new DeviceSecretStorage(context.secrets);
  const statusBar = new InterruptIqStatusBar();
  const tracker = new ActivityTracker({
    windowFocused: vscode.window.state.focused,
    workspaceTrusted: vscode.workspace.isTrusted,
    consentGranted: shareEnabled,
  });

  const pairingManager = new PairingManager(client, storage, extVersion);
  const heartbeatService = new HeartbeatService(client, storage, tracker, {
    extensionVersion: extVersion,
    intervalMs: intervalSeconds * 1000,
    onStatusChange: (state, detail) => statusBar.update(state, detail),
  });
  activeHeartbeatService = heartbeatService;

  // Wire VS Code activity listeners (metadata only; never reads document content or file paths)
  context.subscriptions.push(
    statusBar,
    vscode.window.onDidChangeWindowState((state) => {
      tracker.recordWindowFocus(state.focused);
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.contentChanges.length > 0) {
        tracker.recordEditorInteraction(true);
      }
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      tracker.recordEditorInteraction(false);
    }),
    vscode.debug.onDidStartDebugSession(() => {
      tracker.recordDebugStart();
    }),
    vscode.debug.onDidTerminateDebugSession(() => {
      tracker.recordDebugEnd();
    }),
    vscode.tasks.onDidStartTask(() => {
      tracker.recordTaskStart();
    }),
    vscode.tasks.onDidEndTask(() => {
      tracker.recordTaskEnd();
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      tracker.setWorkspaceTrusted(true);
    })
  );

  registerCommands(context, {
    pairingManager,
    storage,
    tracker,
    heartbeatService,
    statusBar,
    getWebBaseUrl: () =>
      vscode.workspace.getConfiguration('interruptiq').get<string>('serverUrl') || webBaseUrl,
  });

  const existingCreds = await storage.getCredentials();
  if (existingCreds) {
    if (shareEnabled) {
      heartbeatService.start();
    } else {
      heartbeatService.pause();
      statusBar.update('PAUSED');
    }
  } else {
    statusBar.update('DISCONNECTED');
  }
}

export function deactivate(): void {
  activeHeartbeatService?.dispose();
  activeHeartbeatService = null;
}
