import assert from 'assert';
import * as vscode from 'vscode';

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension('interruptiq.interruptiq-vscode');
  assert.ok(ext, 'InterruptIQ VS Code extension must be registered in Extension Host');

  await ext.activate();
  assert.strictEqual(ext.isActive, true, 'Extension must activate cleanly');

  const commands = await vscode.commands.getCommands(true);
  const expectedCommands = [
    'interruptiq.connectAccount',
    'interruptiq.disconnectAccount',
    'interruptiq.pauseSharing',
    'interruptiq.resumeSharing',
    'interruptiq.openDashboard',
    'interruptiq.openFocusWorkspace',
    'interruptiq.showContext',
    'interruptiq.managePrivacy',
  ];

  for (const cmd of expectedCommands) {
    assert.ok(commands.includes(cmd), `Missing registered command: ${cmd}`);
  }

  // Execute read-only context command without throwing
  await vscode.commands.executeCommand('interruptiq.showContext');
}
