# Developer Context Intelligence & Privacy Model

## Collected Signals (Opt-In Only)

- VS Code window focus boolean (`windowFocused`)
- Active debug session boolean (`isDebugging`)
- Active task execution boolean (`isTaskRunning`)
- Aggregate edit count (`recentEditCount`) and interaction timestamp (`lastInteractionAt`)
- Derived context state: `EDITING`, `DEBUGGING`, `TASK_RUNNING`, `ACTIVE`, `IDLE`, `UNFOCUSED`, or `UNKNOWN`

## Never Collected

Source code, document contents, keystrokes, clipboard contents, terminal commands/output, debug variables, git diffs, file paths, workspace directory names, or OS-wide activity.

## Attention Engine v0.2 Precedence

1. Out-of-Office (`ooo`)
2. Non-working hours / breaks (`non_working_hours`)
3. Active calendar meetings (`meeting`) — IDE activity never overrides meetings
4. Explicit calendar focus blocks (`focus_block`)
5. Fresh VS Code `DEBUGGING` / `EDITING` / `TASK_RUNNING` context (within 3-minute `DEVICE_CONTEXT_STALE_MS` window) -> `VSCODE_DEBUGGING_PROTECTED` / `VSCODE_EDITING_PROTECTED` (critical incidents, VIPs, and `maximumDelayMinutes` remain strictly enforced)
