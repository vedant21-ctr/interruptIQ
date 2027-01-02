# VS Code Extension Setup Guide

## 1. Installation

Install the packaged `.vsix` locally from `apps/vscode-extension/`:

```bash
pnpm --filter interruptiq-vscode package:vsix
code --install-extension apps/vscode-extension/interruptiq-vscode-0.1.0.vsix
```

## 2. Connecting Your Account (Device Pairing)

1. Open the Command Palette (`Cmd/Ctrl+Shift+P`) and run **`InterruptIQ: Connect Account`**.
2. VS Code opens your InterruptIQ web session at `/app/integrations?pair=<challengeCode>`.
3. Review the device name and scoped permissions (`context:write`, `focus:read`) and click **Approve VS Code Connection**.
4. Return to VS Code and choose whether to **Enable Sharing** (opt-in).

## 3. Supported Commands

- `InterruptIQ: Connect Account`
- `InterruptIQ: Disconnect Account`
- `InterruptIQ: Pause Context Sharing`
- `InterruptIQ: Resume Context Sharing`
- `InterruptIQ: Open Dashboard`
- `InterruptIQ: Open Focus Workspace`
- `InterruptIQ: Show Developer Context`
- `InterruptIQ: Manage Privacy Settings`
