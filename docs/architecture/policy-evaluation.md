# Policy Evaluation & Comparison (`policy.ts`)

## 1. Presets (`shadow-v0.2`)

| Preset       | Batch Window | Max Delay | Urgent Direct Bypass | Protect Quiet Windows |
| ------------ | ------------ | --------- | -------------------- | --------------------- |
| `BALANCED`   | 90 min       | 60 min    | Yes                  | Yes                   |
| `DEEP_FOCUS` | 120 min      | 90 min    | Yes                  | Yes                   |
| `RESPONSIVE` | 30 min       | 20 min    | Yes                  | No                    |

## 2. Safety Precedence

1. VIP / Priority Senders (`NEVER_SUPPRESS_VIP`)
2. Incident / On-Call Channels (`NEVER_SUPPRESS_INCIDENT`)
3. Priority Channels (`NEVER_SUPPRESS_PRIORITY_CHANNEL`)
4. Unknown Context (`STATE_UNKNOWN_CONSERVATIVE_DELIVER`)
5. Available / OOO / Non-Working Hours -> `DELIVER`
6. Urgent Direct Mention / DM (`DIRECT_MENTION_URGENT`)
7. Meeting / Focus Block / Quiet Window -> bounded `DELAY_TO_MEETING_END`, `BATCH`, or `DELAY_TO_BOUNDARY`

## 3. Policy Comparison (`POST /api/v1/focus-report/compare-policies`)

Evaluates all three presets over identical deduplicated inputs and reports simulated deliveries, delays, longest eligible gap, reviewed harmful delays, and explicit `dataLimitations`.
