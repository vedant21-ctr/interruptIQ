import path from 'path';
import { runTests } from '@vscode/test-electron';

async function main() {
  // Ensure parent IDE's ELECTRON_RUN_AS_NODE does not force VS Code Electron into plain Node mode
  delete process.env.ELECTRON_RUN_AS_NODE;

  const extensionDevelopmentPath = path.resolve(__dirname, '../../..');
  const extensionTestsPath = path.resolve(__dirname, './suite/index');

  await runTests({
    version: '1.96.4',
    extensionDevelopmentPath,
    extensionTestsPath,
    launchArgs: ['--disable-extensions'],
  });
}

main().catch((err) => {
  console.error('Failed to run VS Code Extension Host tests:', err);
  process.exit(1);
});
