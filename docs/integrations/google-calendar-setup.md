# Google Calendar Integration Setup Guide

## 1. Google Cloud Project & API

1. Create or select a project in Google Cloud Console.
2. Enable **Google Calendar API**.
3. Configure the **OAuth consent screen** (External or Internal), adding authorized test users until production verification is completed.

## 2. Create OAuth 2.0 Credentials

1. Create an **OAuth client ID** (**Web application**).
2. Add Authorized Redirect URI:
   - Local: `http://localhost:3001/api/v1/integrations/google/callback`
   - Production: `https://<your-api-domain>/api/v1/integrations/google/callback`
3. Minimum required read-only scopes:
   - `https://www.googleapis.com/auth/calendar.events.readonly`
   - `https://www.googleapis.com/auth/userinfo.email`

## 3. Environment Variables (Never Commit Secrets)

```bash
GOOGLE_CLIENT_ID=<your-google-client-id>
GOOGLE_CLIENT_SECRET=<your-google-client-secret>
```

## 4. Incremental Sync Semantics

- Initial sync paginates `events.list` with `timeMin`, `timeMax`, `singleEvents=true`, and persists `nextSyncToken` in `IntegrationConnection.syncCursor`.
- Subsequent incremental syncs send `syncToken` **without** `timeMin`/`timeMax`/`orderBy` per Google Calendar API constraints, and recover from `410 Gone` by falling back to a fresh historical sync.
