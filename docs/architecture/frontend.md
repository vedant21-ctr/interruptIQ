# Frontend Architecture

**Framework:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4  
**Routing:** `react-router-dom` v7 with route-level `React.lazy` code splitting  
**Server State:** `@tanstack/react-query` v5 (query caching, deduplication, mutation invalidation, `queryClient.clear()` on logout/401)

## Directory Structure (`apps/web/src/`)

- `app/providers/`: `ThemeProvider`, `ToastProvider`, `AuthProvider`
- `app/layouts/AppShell.tsx`: Responsive collapsible desktop sidebar, top bar, breadcrumbs, `Cmd/Ctrl+K` command palette trigger, mobile drawer & bottom nav
- `components/ui/`: Reusable accessible primitives (`Button`, `Input`, `Textarea`, `Select`, `Card`, `Badge`, `Skeleton`, `EmptyState`, `ErrorState`, `Switch`, `Dialog`)
- `components/navigation/`: `Logo`, `CommandPalette`
- `features/`: `auth`, `onboarding`, `dashboard`, `inbox`, `focus`, `timeline`, `insights`, `replay`, `policies`, `integrations`, `settings`

## Feature-to-API Mapping

- **Auth & Profile:** `POST /auth/login`, `POST /auth/register`, `POST /auth/logout`, `GET /auth/me`, `GET/PATCH /users/me`
- **Onboarding & Policies:** `GET/PATCH /focus-report/preferences`, `GET/PATCH /privacy/preferences`
- **Overview & Insights:** `POST /focus-report/generate`, `POST /focus-report/review`, `GET /focus-report/evaluation`, `GET /focus-report/calibration`
- **Inbox:** `GET /events` (with `search`, `source`, `decision`, `page`, `limit`), `POST /feedback`
- **Focus Workspace:** `GET /focus-sessions`, `POST /focus-sessions`, `POST /focus-sessions/:id/end`
- **Timeline:** `POST /focus-report/generate` (`simulatedDeliveries`)
- **Attention Replay:** `POST /focus-report/compare-policies`
- **Integrations:** `GET /integrations`, `GET /integrations/:provider/connect`, `POST /integrations/:provider/{sync,pause,resume}`, `DELETE /integrations/:provider`
