# Frontend Testing Strategy

## Unit & Component Tests (`pnpm --filter @interrupt-iq/web test`)

- **Framework:** Vitest 3 + React Testing Library + `@testing-library/jest-dom/vitest`.
- **Coverage:** `App.test.tsx`, `IntegrationsPage.test.tsx`, `FocusReportPage.test.tsx`, `Features.test.tsx` (covering Auth, Focus sessions, Inbox, Policies, Settings, Integrations, and Focus Report states).

## Browser E2E, Accessibility & Responsive Tests (`pnpm --filter @interrupt-iq/web test:e2e`)

- **Framework:** Playwright + `@axe-core/playwright`.
- **Scope:** Full Nginx + Fastify API flow (`http://localhost:80`) exercising isolated user registration, all 9 routes + onboarding, FocusSession persistence across page reload, `Ctrl+K` command palette, theme switching, Axe accessibility scan, and 7-viewport (`1920x1080` down to `360x800`) horizontal overflow + screenshot capture.
