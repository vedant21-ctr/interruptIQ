# Account Lifecycle & Security Architecture

## Email Verification

- `POST /api/v1/auth/register` generates a 32-byte random token, stores its SHA-256 hash in Prisma `Verification` (`identifier = "email_verify:<userId>"`, 24h TTL), and dispatches a verification email via `MailService` when SMTP is configured.
- `POST /api/v1/auth/verify-email/request` resends a fresh single-use verification link (returning `503` if SMTP is unconfigured).
- `POST /api/v1/auth/verify-email/confirm` verifies the SHA-256 hash, checks expiry, sets `User.emailVerified = true`, and deletes all pending verification tokens for that user.

## Password Recovery

- `POST /api/v1/auth/forgot-password` returns a consistent `200` anti-enumeration response for both existing and unknown emails, invalidates prior `pwreset:<userId>` tokens, and stores a 30-minute SHA-256 token hash.
- `POST /api/v1/auth/reset-password` consumes the token single-use, enforces bcrypt 72-byte bounds, updates `Account.password`, revokes all DB `Session` rows and Redis revocation cache keys, and clears the `iiq_token` cookie.

## Session Management, Export & Account Deletion

- `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/:id`, `POST /api/v1/auth/sessions/revoke-others`, and `POST /api/v1/auth/change-password`.
- `GET /api/v1/users/me/export` exports profile, preferences, non-secret integration summaries, calendar blocks, focus sessions, and normalized events/decisions.
- `DELETE /api/v1/users/me` requires current password + `"DELETE"` confirmation and cascades all user-owned records.
