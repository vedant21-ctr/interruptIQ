# End-to-End Testing Guide

## Running Playwright + Axe + Mailpit E2E

1. Ensure Docker Compose stack is running and healthy (`postgres`, `redis`, `mailpit`, `api`, `worker`, `web`).
2. Run: `pnpm --filter @interrupt-iq/web test:e2e`.

## Covered Journeys (`apps/web/e2e/app.spec.ts`)

- Public website pages (`/`, `/features`, `/how-it-works`, `/integrations`, `/privacy`, `/security`, `/faq` accordion, unauthenticated `/app` redirect, invalid route fallback).
- Real Mailpit verification & password recovery (`register` -> Mailpit `/verify-email` -> `onboarding` -> all 9 `/app/*` routes -> FocusSession reload persistence -> `logout` -> `/forgot-password` -> Mailpit `/reset-password` -> login with new password).
- `@axe-core/playwright` scans and 7-viewport (`1920x1080` to `360x800`) overflow checks + screenshots in `apps/web/test-results/screenshots/`.
