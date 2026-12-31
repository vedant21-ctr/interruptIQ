# Frontend & UI/UX Audit

**Scope:** `apps/web` (`App.tsx`, `components/`, `pages/`, `hooks/`)  
**Note on Browser Inspection:** Live Vite (`http://localhost:5173`) and Fastify (`http://localhost:3001`) servers started cleanly, but automated Chrome DevTools inspection was blocked because Chrome remote debugging (`DevToolsActivePort`) is not enabled on the host. Findings below are verified from direct source review and build output.

## 1. Architecture & State Management

- **Monolithic `App.tsx` (727 lines):** Manages JWT auth, `localStorage` persistence (`iiq_token`), global loading/error banners, all 8 tab routes, context form state, event injector state, and multi-step simulation orchestration (`events` -> `decision/evaluate` -> `memory` -> `memory/retrieve` -> `critic/evaluate`).
- **Hardcoded API Base:** `http://localhost:3001/api/v1` is hardcoded in `App.tsx:25`, `useRealtimeData.ts:4`, and `FocusReportPage.tsx:16` (no `import.meta.env.VITE_API_BASE_URL`).
- **Dead / Unused Modules:** `useRealtimeData.ts` and `useUserContext.ts` exist alongside `App.tsx` with duplicate API logic and mock `heart_rate` generation, while `App.tsx` implements its own fetch/auth flow.

## 2. Page-by-Page & Component Findings

| Surface                                        | Status               | Findings                                                                                                                                                                                                                 |
| ---------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Login / Register (`App.tsx:293-376`)           | Working (scaffold)   | Prefilled credentials (`operator@interrupt-iq.com` / `Password123!`). No form validation feedback beyond API error banner; no password visibility toggle.                                                                |
| Header (`Header.tsx`)                          | Needs responsive fix | 8-button `<nav>` has no `overflow-x-auto` or mobile drawer/menu; will overflow or crush on `1024x768`, `768x1024`, `390x844`, and `360x800`. Hardcodes `"Host: Online"` with pulsing green dot regardless of API health. |
| Dashboard (`DashboardPage.tsx`)                | Working              | Renders `StatsMatrix` + recent events/decisions lists. Fetches `limit=10` in `App.tsx`, so counts reflect page size rather than totals.                                                                                  |
| Focus Report (`FocusReportPage.tsx`)           | Working (v0)         | Calls `POST /focus-report/generate` and `POST /focus-report/reviews`. Does **not** expose `evaluation-summary`, `calibration-analysis`, `harmCategory` selector on `DISAGREE`, or date-range picker.                     |
| Context Simulator (`ContextSimulatorPage.tsx`) | Working              | Controlled form calling `PATCH /context/current`. `workingMode` option values mix casing (`deep-work`, `MEETING`, `chill`).                                                                                              |
| Event Injector (`InjectorPage.tsx`)            | Working              | Displays last simulation decision + AI Critic report and Accept/Override/Dismiss buttons.                                                                                                                                |
| Decisions (`DecisionsPage.tsx`)                | Working              | Client-side filter (`ALL`, `IMMEDIATE`, `BATCH`, `IGNORE`) over the 10 fetched items; does not filter server-side or handle `DELAY`/`NOTIFY NOW` values from `ai-core`.                                                  |
| Feedback (`FeedbackPage.tsx`)                  | Working              | Lists first 5 decisions with Accept/Override buttons; no pagination or feedback history list.                                                                                                                            |
| Memory Explorer (`MemoryExplorerPage.tsx`)     | Working              | Client-side substring filter on `explanation` over 10 items; does not trigger semantic query search or reindexing.                                                                                                       |
| Settings (`SettingsPage.tsx`)                  | Incomplete / Unsafe  | Displays raw JWT `token` in DOM (`truncate max-w-[200px]`), hardcodes Fastify `"Connected"` badge, and has **no UI** for Slack/Google OAuth connect, pause, resume, or disconnect.                                       |

## 3. UI/UX, Accessibility & Performance

- **Bundle Size:** `vite build` emits a `757.31 kB` JS bundle (`213.96 kB` gzip) with no route-based code splitting (`React.lazy`).
- **Accessibility:** `select-none` on root container (`App.tsx:380`) blocks text selection; icon-only logout button lacks `aria-label`; custom `<button>` tabs lack `role="tablist"`/`aria-current`; form inputs lack `htmlFor`/`id` associations.
- **Backend-Only Features Not Exposed in UI:** User profile (`GET/PATCH /users/me`), Slack/Google OAuth & sync controls (`/integrations/*`), Focus Report evaluation summary & calibration (`/focus-report/evaluation-summary`, `/calibration-analysis`), memory reindexing (`/memory/reindex`), and decision delete/feedback analytics detail.
