# Device Pairing & Authentication Architecture

VS Code devices never receive web session cookies or full-access user JWTs.

1. **Challenge Creation (`POST /api/v1/devices/pair/challenge`):** Generates a 24-byte `challengeCode`, a 32-byte `pollingSecret` (stored server-side as a SHA-256 `pollingSecretHash`), and a 10-minute expiration.
2. **Browser Approval (`POST /api/v1/devices/pair/approve`):** Requires an authenticated InterruptIQ user session + CSRF protection. Atomically claims the `PENDING` challenge, mints `iiq_dev_<32-bytes>`, stores `sha256(deviceToken)` on `DeviceConnection`, and temporarily encrypts the token with AES-256-GCM on the challenge.
3. **Single-Use Completion (`POST /api/v1/devices/pair/complete`):** Verifies `pollingSecret` with `crypto.timingSafeEqual`, atomically marks the challenge `COMPLETED`, clears `pendingToken`, and returns `deviceToken` once for storage in VS Code `SecretStorage`.
4. **Scoped Enforcement:** `authenticateDevice(requiredScope)` rejects revoked, expired, or deleted-account devices and enforces `context:write` / `focus:read` scopes.
