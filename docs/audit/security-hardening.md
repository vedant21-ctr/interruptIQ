# Phase 1 Security Hardening Audit

**Date:** 2026-12-31  
**Branch:** `chore/project-recovery`

## Threat Model Summary

- **Sensitive Assets:** User credentials (`Account.password`), JWT signing key (`JWT_SECRET`), PostgreSQL `Session` records, third-party OAuth `accessToken`/`refreshToken`, `Event`/`Decision`/`MemoryEpisode` user records, `User.privacyPreferences`.
- **Trust Boundaries:** Browser ↔ API (`/api/v1`), API ↔ OAuth Providers (Slack/Google), Slack Webhooks → API (`/slack/events`), API ↔ PostgreSQL/Redis.
- **Primary Threats Addressed:**
  - OAuth account-linking CSRF & open redirects → fixed via single-use Redis state, PKCE `S256`, session HMAC cookie, and origin allowlist.
  - Plaintext OAuth tokens at rest → fixed via AES-256-GCM (`v1:keyId:iv:tag:ct`) + idempotent migration helper.
  - Production misconfiguration (`JWT_SECRET` default, mock integrations) → fixed via strict `validateEnv()` startup checks.
  - Stateless unrevocable JWTs & `localStorage` token exposure → fixed via DB-backed `Session` + Redis revocation + `HttpOnly` cookies + `SettingsPage` cleanup.
  - Cross-user IDOR/oracle leaks → verified across all modules and fixed `MemoryService.createEpisode` ownership-before-existence check.
  - Slack webhook replay/future timestamps & body re-serialization → fixed via raw-body parser and bidirectional 300s timestamp window.

## Dependency & Secret Scan Findings

- **Tracked File Secret Scan:** 0 secrets found (`git grep` across tracked files excluding `pnpm-lock.yaml`).
- **Production Dependency Audit (`pnpm audit --prod`):**
  - **Initial Phase 1 baseline:** 52 advisories (`1 critical, 17 high, 26 moderate, 8 low`).
  - **Phase 2 after `axios` update (`1.20.0` → `1.23.0`):** 47 advisories (`1 critical, 13 high, 25 moderate, 8 low`).

### Critical & High Advisories Breakdown (Phase 2)

| Severity  | Package            | Dependency Path                                          | Vulnerable Version              | Patched Version | Runtime Applicability & Remediation                                                                                                                                                                                                                              |
| --------- | ------------------ | -------------------------------------------------------- | ------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical  | `vite`             | `apps/web > @tailwindcss/vite@4.3.3 > vite`              | `>=4.0.0 <6.4.6` (`4.5.2`)      | `>=6.4.6`       | **Dev/build only** (not served in Nginx runtime). Blocked by root/workspace Vite v4/v6 pinning; upgrade alongside `@tailwindcss/vite` in dedicated build-tooling pass.                                                                                           |
| High (x2) | `vite`             | `apps/web > @tailwindcss/vite@4.3.3 > vite`              | `<=5.4.8` / `<=6.4.3`           | `>=6.4.6`       | **Dev/build only**; same remediation as above.                                                                                                                                                                                                                   |
| High      | `source-map-js`    | `apps/web > @tailwindcss/vite@4.3.3 > ...`               | `<1.2.2`                        | `>=1.2.2`       | **Dev/build only**; CSS build sourcemap dependency.                                                                                                                                                                                                              |
| High (x5) | `fastify`          | `apps/api > fastify`                                     | `4.20.0` (`<5.7.2` / `<5.12.2`) | `>=5.12.2`      | **API runtime**. Requires Fastify v5 major migration (`@fastify/cors`, `@fastify/helmet`, `@fastify/cookie`, `@fastify/swagger`, `@fastify/swagger-ui`, `@fastify/rate-limit`). Planned as dedicated Fastify v5 upgrade checkpoint before production deployment. |
| High (x2) | `find-my-way`      | `apps/api > fastify@4.20.0 > find-my-way`                | `7.7.0` (`<8.2.2` / `<=9.6.0`)  | `>=9.6.1`       | **API runtime** router via `fastify@4.20.0`; resolved by Fastify v5 migration.                                                                                                                                                                                   |
| High      | `@fastify/static`  | `apps/api > @fastify/swagger-ui@2.1.0 > @fastify/static` | `6.12.0` (`<=10.1.0`)           | `>=10.1.1`      | **API runtime** Swagger UI static assets; resolved by `@fastify/swagger-ui` + Fastify v5 upgrade (or disabling Swagger UI in production).                                                                                                                        |
| High      | `axios`            | `apps/web > axios`                                       | `1.20.0` (`<1.21.0`)            | `>=1.21.0`      | **Remediated in Phase 2**: updated to `axios@1.23.0` (`pnpm --filter @interrupt-iq/web update axios`).                                                                                                                                                           |
| High (x3) | `follow-redirects` | `apps/web > axios@1.20.0 > follow-redirects`             | `<=1.16.1`                      | `>=1.16.2`      | **Remediated in Phase 2** via `axios@1.23.0` update.                                                                                                                                                                                                             |
| High      | `zod`              | `apps/api > zod`                                         | `3.25.76` (`<4.6.6`)            | `>=4.6.6`       | **API runtime** schema validation; requires Zod v4 migration review.                                                                                                                                                                                             |
| High      | `es-toolkit`       | `apps/web > recharts@3.10.1 > es-toolkit`                | `1.52.0` (`<1.53.1`)            | `>=1.53.1`      | **Frontend runtime** charting utility; upgrade `recharts` / `es-toolkit` in UI dependency pass.                                                                                                                                                                  |

## Phase 2 Security Follow-Up Fixes

- **CSRF Origin/Header Guard (`apps/api/src/app.ts` & `apps/web/src/lib/api.ts`):** Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) without a `Bearer` token must present a same-origin `Origin`/`Referer` matching `CORS_ORIGIN` or `X-Requested-With` header.
- **Bcrypt 72-Byte Limit (`apps/api/src/modules/auth/auth.routes.ts`):** `RegisterSchema` enforces `Buffer.byteLength(password, 'utf8') <= 72` to prevent silent bcrypt truncation.
- **Executable Token Migration CLI (`apps/api/src/modules/integrations/token-migration.ts`):** Added `pnpm --filter @interrupt-iq/api migrate:tokens` entrypoint for encrypting any legacy plaintext `IntegrationConnection` tokens.
