# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in InterruptIQ, please report it privately to the maintainers rather than opening a public GitHub issue. Include reproduction steps, affected endpoints/files, and potential impact.

## Security Architecture Summary

- **Authentication & Sessions:** Password hashing via `bcryptjs` (12 rounds), `HS256` JWTs with `iss`/`aud`/`sid` claims backed by PostgreSQL `Session` records, Redis revocation cache on logout, and `HttpOnly` + `SameSite=Lax` cookies (`Secure` in production) for browser clients.
- **OAuth & Integrations:** Cryptographically random 32-byte `state` stored single-use in Redis with 10-minute TTL, PKCE (`S256`), `HttpOnly` browser session binding cookie, and redirect origin allowlisting.
- **Token Encryption at Rest:** `IntegrationConnection.accessToken` and `refreshToken` are encrypted with AES-256-GCM (`v1:<keyId>:<iv>:<tag>:<ciphertext>`) using a dedicated `TOKEN_ENCRYPTION_KEY` separate from `JWT_SECRET`, with `TOKEN_ENCRYPTION_PREVIOUS_KEYS` rotation support.
- **Privacy First:** Raw Slack message text and Google Calendar event titles/descriptions/attendees are inspected transiently in memory during normalization and discarded before persistence.
- **Production Environment Guards:** `validateEnv()` rejects missing or default `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL`, `REDIS_URL`, `ALLOWED_ORIGINS`, or `ALLOW_MOCK_INTEGRATIONS=true` when `NODE_ENV=production`.
