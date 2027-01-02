# Gmail Integration Setup Guide

InterruptIQ integrates with Gmail using OAuth 2.0 + PKCE and the **read-only `gmail.metadata` scope** (`https://www.googleapis.com/auth/gmail.metadata`).

---

## 1. Google Cloud Console Configuration

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select your project (you can reuse the same OAuth client as Google Calendar or use a dedicated project).
2. Enable the **Gmail API** under **APIs & Services -> Library**.
3. Configure the **OAuth consent screen**:
   - Add scopes:
     - `https://www.googleapis.com/auth/gmail.metadata`
     - `https://www.googleapis.com/auth/userinfo.email`
   - While in **Testing** mode, add authorized test user email addresses.
4. Under **APIs & Services -> Credentials**, open your OAuth 2.0 Web Client and add the authorized redirect URI:
   - Local development: `http://localhost:3001/api/v1/integrations/gmail/callback`
   - Production: `https://<your-api-domain>/api/v1/integrations/gmail/callback`

---

## 2. Local Environment Variables

Add (or reuse) your Google OAuth credentials in `.env` (never commit `.env`):

```env
GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
APP_BASE_URL=http://localhost:3001
```

Restart the API and worker containers:

```bash
docker compose up -d --build api worker
```

---

## 3. Scope Selection & Privacy Boundaries

InterruptIQ intentionally requests **`gmail.metadata`** instead of `gmail.readonly`, `gmail.modify`, or `mail.google.com`:

- **Permitted:** Message headers (`From`, `Subject`, `Date`), `labelIds`, `threadId`, `internalDate`, and `users.history.list`.
- **Forbidden by Google under `gmail.metadata`:**
  - Full message bodies (`format=full`, `format=raw`) and attachments are never accessible.
  - The `q` search query parameter on `users.messages.list` is forbidden by the Gmail API under `gmail.metadata`; InterruptIQ therefore paginates `messages.list` without `q` and stops once messages fall outside the bounded 14-day / 100-message initial window.
- **Read-Only Shadow Policy:** InterruptIQ never marks emails as read, archives messages, sends replies, or modifies Gmail labels.

---

## 4. Google OAuth Verification & API User Data Policy

Because `https://www.googleapis.com/auth/gmail.metadata` is classified by Google as a **Restricted Scope**:

1. **Testing Mode:** Up to 100 test users added in Google Cloud Console can authorize without Google verification.
2. **Production Launch:** Public SaaS deployment requires Google OAuth App Verification and an annual **CASA (Cloud Application Security Assessment)** Tier 2/3 review under the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including Limited Use compliance (InterruptIQ never transfers Gmail data to third-party LLM APIs).

---

## 5. Troubleshooting

- **`redirect_uri_mismatch`:** Verify `${APP_BASE_URL}/api/v1/integrations/gmail/callback` is registered verbatim in Google Cloud Console.
- **`REAUTHORIZATION_REQUIRED` after consent:** Ensure the user did not uncheck the Gmail metadata permission checkbox on the consent screen, and verify `gmail.metadata` is enabled on the OAuth client.
- **Expired `historyId` (`404`):** InterruptIQ automatically clears the stale `syncCursor` and falls back to a bounded historical metadata sync.
