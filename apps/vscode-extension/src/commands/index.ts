import * as vscode from 'vscode';
import { PairingManager } from '../authentication/pairingManager';
import { ActivityTracker } from '../context/activityTracker';
import { HeartbeatService } from '../context/heartbeatService';
import { DeviceSecretStorage } from '../storage/secretStorage';
import { InterruptIqStatusBar } from '../ui/statusBar';

export interface CommandDependencies {
  pairingManager: PairingManager;
  storage: DeviceSecretStorage;
  tracker: ActivityTracker;
  heartbeatService: HeartbeatService;
  statusBar: InterruptIqStatusBar;
  getWebBaseUrl: () => string;
}

export function registerCommands(
  context: vscode.ExtensionContext,
  deps: CommandDependencies
): void {
  const disposables: vscode.Disposable[] = [
    vscode.commands.registerCommand('interruptiq.connectAccount', async () => {
      try {
        const creds = await deps.pairingManager.startPairing({
          openExternalUrl: (url) => vscode.env.openExternal(vscode.Uri.parse(url)),
          onStatusChange: (s, detail) => deps.statusBar.update(s, detail),
        });

        const choice = await vscode.window.showInformationMessage(
          `InterruptIQ connected (${creds.deviceName}). Enable privacy-minimized developer context sharing?`,
          'Enable Sharing',
          'Keep Paused'
        );

        const enable = choice === 'Enable Sharing';
        await vscode.workspace
          .getConfiguration('interruptiq')
          .update('shareContextEnabled', enable, vscode.ConfigurationTarget.Global);
        deps.tracker.setConsentGranted(enable);

        if (enable) {
          deps.heartbeatService.resume();
          deps.heartbeatService.start();
        } else {
          deps.heartbeatService.pause();
        }
      } catch (err: any) {
        deps.statusBar.update('DISCONNECTED', err?.message);
        void vscode.window.showErrorMessage(`InterruptIQ pairing failed: ${err?.message}`);
      }
    }),

    vscode.commands.registerCommand('interruptiq.disconnectAccount', async () => {
      await deps.pairingManager.disconnect();
      deps.heartbeatService.pause();
      deps.tracker.setConsentGranted(false);
      deps.statusBar.update('DISCONNECTED');
      void vscode.window.showInformationMessage('InterruptIQ account disconnected.');
    }),

    vscode.commands.registerCommand('interruptiq.pauseSharing', async () => {
      await vscode.workspace
        .getConfiguration('interruptiq')
        .update('shareContextEnabled', false, vscode.ConfigurationTarget.Global);
      deps.tracker.setConsentGranted(false);
      deps.heartbeatService.pause();
      deps.statusBar.update('PAUSED');
      void vscode.window.showInformationMessage('InterruptIQ context sharing paused.');
    }),

    vscode.commands.registerCommand('interruptiq.resumeSharing', async () => {
      const creds = await deps.storage.getCredentials();
      if (!creds) {
        void vscode.window.showWarningMessage(
          'Connect your InterruptIQ account before resuming context sharing.'
        );
        return;
      }
      await vscode.workspace
        .getConfiguration('interruptiq')
        .update('shareContextEnabled', true, vscode.ConfigurationTarget.Global);
      deps.tracker.setConsentGranted(true);
      deps.heartbeatService.resume();
      void vscode.window.showInformationMessage('InterruptIQ context sharing resumed.');
    }),

    vscode.commands.registerCommand('interruptiq.openDashboard', async () => {
      const base = deps.getWebBaseUrl().replace(/\/$/, '');
      await vscode.env.openExternal(vscode.Uri.parse(`${base}/app`));
    }),

    vscode.commands.registerCommand('interruptiq.openFocusWorkspace', async () => {
      const base = deps.getWebBaseUrl().replace(/\/$/, '');
      await vscode.env.openExternal(vscode.Uri.parse(`${base}/app/focus`));
    }),

    vscode.commands.registerCommand('interruptiq.showContext', async () => {
      const snap = deps.tracker.getSnapshot();
      const creds = await deps.storage.getCredentials();
      const status = creds
        ? deps.heartbeatService.isPaused()
          ? 'Paused'
          : snap.contextState
        : 'Disconnected';
      void vscode.window.showInformationMessage(`InterruptIQ Context: ${status} — ${snap.reason}`);
    }),

    vscode.commands.registerCommand('interruptiq.managePrivacy', async () => {
      const base = deps.getWebBaseUrl().replace(/\/$/, '');
      await vscode.env.openExternal(vscode.Uri.parse(`${base}/app/settings`));
    }),
  ];

  context.subscriptions.push(...disposables);
}
