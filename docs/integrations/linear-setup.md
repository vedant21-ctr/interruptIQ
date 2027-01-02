# Linear Integration Setup Guide

InterruptIQ integrates with Linear using OAuth 2.0 + PKCE and the **read-only `read` scope**.

---

## 1. Linear OAuth Application Configuration

1. Open Linear **Settings -> API -> OAuth Applications** and create a new OAuth application.
2. Add the authorized callback URL:
   - Local development: `http://localhost:3001/api/v1/integrations/linear/callback`
   - Production: `https://<your-api-domain>/api/v1/integrations/linear/callback`
3. Copy the **Client ID** and **Client Secret**.

---

## 2. Local Environment Variables

Set the Linear OAuth credentials in `.env` (never commit `.env`):

```env
LINEAR_CLIENT_ID=your-linear-oauth-client-id
LINEAR_CLIENT_SECRET=your-linear-oauth-client-secret
APP_BASE_URL=http://localhost:3001
```

Restart the API and worker containers:

```bash
docker compose up -d --build api worker
```

---

## 3. Permissions & Read-Only Boundaries

- **Requested Scope:** `read` only (no `write`, `issues:create`, `comments:create`, or `admin` scopes).
- **Authorized Data Retrieved:**
  - `viewer` identity and organization metadata (`id`, `name`, `email`, `organization`).
  - `notifications` (issue assignments, mentions, comments, status/priority updates).
  - `viewer.assignedIssues` updated within the sync window.
- **Shadow Policy Guarantee:** InterruptIQ never creates, edits, comments on, or reassigns Linear issues.

---

## 4. Troubleshooting

- **`redirect_uri` mismatch:** Ensure `${APP_BASE_URL}/api/v1/integrations/linear/callback` matches your Linear OAuth application settings verbatim.
- **`RATE_LIMITED` / `429`:** Linear caps standard OAuth tokens at 2,500 requests/hour. InterruptIQ honors `Retry-After` and `X-RateLimit-Requests-Reset` headers and delays BullMQ jobs automatically.
- **`REAUTHORIZATION_REQUIRED`:** Reconnect Linear from `/app/integrations` if the token was revoked in Linear workspace settings.
