# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in InterruptIQ, please report it privately to the maintainers rather than opening a public GitHub issue. Include reproduction steps, affected endpoints/files, and potential impact.

## Security Architecture Summary

- **Authentication & Sessions:** Password hashing via `bcryptjs` (12 rounds, 72-byte UTF-8 guard), `HS256` JWTs with `iss`/`aud`/`sid` claims backed by PostgreSQL `Session` records, Redis revocation cache on logout, and `HttpOnly` + `SameSite=Lax` cookies (`Secure` in production) with CSRF Origin/Referer checks for browser clients.
- **Email Verification & Password Recovery:** Cryptographically random single-use tokens stored as SHA-256 hashes with expiration (`24h` for email verification, `30m` for password reset). Password reset invalidates outstanding reset tokens, revokes all active user sessions in PostgreSQL and Redis, and clears auth cookies.
- **Account Data Rights:** Authenticated users can export their account/activity JSON (`GET /api/v1/users/me/export`) and permanently delete their account and cascading records (`DELETE /api/v1/users/me`) with password confirmation.
- **OAuth & Integrations:** Cryptographically random 32-byte `state` stored single-use in Redis with 10-minute TTL, PKCE (`S256`), `HttpOnly` browser session binding cookie, and redirect origin allowlisting.
- **Token Encryption at Rest:** `IntegrationConnection.accessToken` and `refreshToken` are encrypted with AES-256-GCM (`v1:<keyId>:<iv>:<tag>:<ciphertext>`) using a dedicated `TOKEN_ENCRYPTION_KEY` separate from `JWT_SECRET`, with `TOKEN_ENCRYPTION_PREVIOUS_KEYS` rotation support.
- **Privacy First:** Raw Slack message text and Google Calendar event titles/descriptions/attendees are inspected transiently in memory during normalization and discarded before persistence.
- **Production Environment Guards:** `validateEnv()` rejects missing or default `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL`, `REDIS_URL`, `ALLOWED_ORIGINS`, or `ALLOW_MOCK_INTEGRATIONS=true` when `NODE_ENV=production`. Production email delivery requires `SMTP_HOST`, `SMTP_FROM`, a trusted HTTPS `APP_URL`/`WEB_URL`, and TLS (`SMTP_SECURE=true` or port 587 STARTTLS).
