# Integration & Credential Security

## 1. OAuth State & PKCE Lifecycle (`oauth-state.service.ts`)

1. `GET /api/v1/integrations/:provider/connect` requires an authenticated session (`request.user.sessionId`).
2. Generates a 32-byte random `state` (`base64url`), a 32-byte PKCE `codeVerifier`, and `S256` `codeChallenge`.
3. Validates optional `redirect` URL against `FRONTEND_URL` / `ALLOWED_ORIGINS`.
4. Persists `{ userId, sessionId, provider, codeVerifier, redirectUrl }` in Redis (`oauth:state:<state>`, TTL `600s`) and sets an `HttpOnly` `iiq_oauth_state` cookie containing `HMAC-SHA256(JWT_SECRET, state:sessionId)`.
5. `GET /api/v1/integrations/:provider/callback` atomically consumes `oauth:state:<state>` (Redis Lua `GET`+`DEL` + in-process lock), verifies `provider` match and `iiq_oauth_state` cookie HMAC, and binds the connection strictly to `stateRecord.userId`.

## 2. AES-256-GCM Token Encryption & Rotation (`crypto.service.ts`)

- **Format:** `v1:<keyId>:<12-byte-iv-hex>:<16-byte-tag-hex>:<ciphertext-hex>`.
- **Key Management:** Dedicated 32-byte (64 hex char) `TOKEN_ENCRYPTION_KEY` (separate from `JWT_SECRET`), with `TOKEN_ENCRYPTION_KEY_ID` (default `k1`) and comma-separated `TOKEN_ENCRYPTION_PREVIOUS_KEYS` (`k0:<hex>`) for zero-downtime key rotation.
- **No Plaintext Fallback:** `decryptToken()` rejects unencrypted values.
- **Legacy Migration:** `migratePlaintextIntegrationTokens(prisma)` in `token-migration.ts` idempotently encrypts any plaintext `IntegrationConnection` tokens.

## 3. Slack Webhook Verification

- `POST /api/v1/integrations/slack/events` preserves exact raw request bytes (`rawBody`), checks timestamp freshness in **both directions** (`|now - ts| <= 300s`), verifies `v0=` HMAC-SHA256 via `crypto.timingSafeEqual`, and requires `SLACK_SIGNING_SECRET` in production or when Slack is configured.
