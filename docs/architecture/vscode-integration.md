# VS Code Integration Architecture

The InterruptIQ VS Code extension (`apps/vscode-extension/`) runs as a lightweight Node-based VS Code Extension Host bundle (`esbuild`) that communicates with `/api/v1/devices/*` using scoped per-device Bearer credentials stored in VS Code `SecretStorage`.

- **Extension Host Entry:** `src/extension.ts`
- **Pairing Manager:** `src/authentication/pairingManager.ts`
- **Activity Tracker & Classifier:** `src/context/activityTracker.ts`, `src/context/classifier.ts`
- **Heartbeat Sync:** `src/context/heartbeatService.ts` (configurable 15–300s interval, immediate transition updates, monotonic sequence numbers, exponential backoff with jitter)
- **Status Bar & Commands:** `src/ui/statusBar.ts`, `src/commands/index.ts`
