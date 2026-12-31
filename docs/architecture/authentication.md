# Authentication & Session Architecture

## 1. Lifecycle

1. **Registration (`POST /api/v1/auth/register`):** Normalizes email (`trim().toLowerCase()`), enforces password length `8–128`, hashes with `bcryptjs` (12 salt rounds), creates `User` + `Account` in a Prisma transaction, and issues a session.
2. **Login (`POST /api/v1/auth/login`):** Verifies password against `Account.password`, returning uniform `401 Invalid email or password` for unknown emails or bad passwords to prevent credential enumeration.
3. **Session & JWT Issuance:**
   - Creates a `Session` row in PostgreSQL (`id = crypto.randomUUID()`, `token = sha256(random 32 bytes)`, `expiresAt = +12h`, `ipAddress`, `userAgent`).
   - Signs JWT with `algorithm: 'HS256'`, `issuer: 'interrupt-iq-api'`, `audience: 'interrupt-iq-web'`, `jwtid: sessionId`, `expiresIn: 43200`.
   - Sets `iiq_token` `HttpOnly; Path=/; SameSite=Lax` (`; Secure` in production) cookie and returns `{ token, user }` for API clients.
4. **Request Verification (`authenticate` middleware):**
   - Extracts token from `Authorization: Bearer <token>` or `iiq_token` cookie.
   - Verifies JWT signature, `HS256` algorithm, `iss`, `aud`, and `sid`.
   - Checks Redis revocation cache (`session:revoked:<sid>`) and PostgreSQL `Session` (`expiresAt > now` and `!user.deletedAt`).
5. **Logout (`POST /api/v1/auth/logout`):** Deletes the `Session` row, writes `session:revoked:<sid>` to cache, and clears the `iiq_token` cookie.

## 2. Browser Security

- `apps/web/src/lib/api.ts` uses `withCredentials: true` against `/api/v1` (proxied in Vite dev and Nginx Docker) and does **not** store JWTs in `localStorage` or React state.
- `401` responses trigger automatic session cleanup and redirect to the login screen.
