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
- **Production Dependency Audit (`pnpm audit --prod`):** 52 advisories reported (`8 low | 26 moderate | 17 high | 1 critical`), primarily transitive dependencies under `fastify@4.20.0` (e.g., `fast-uri`, `@fastify/swagger-ui`, `axios`). Major framework upgrades are deferred to a dedicated dependency-upgrade pass.
