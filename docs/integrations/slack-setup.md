# Slack Integration Setup Guide

## 1. Create the Slack App

1. Open https://api.slack.com/apps and create a new Slack App (**From scratch**).
2. Under **OAuth & Permissions**, add Redirect URL:
   - Local: `http://localhost:3001/api/v1/integrations/slack/callback`
   - Production: `https://<your-api-domain>/api/v1/integrations/slack/callback`
3. Under **User Token Scopes**, configure minimum required read-only scopes:
   - `channels:history`, `channels:read`
   - `groups:history`, `groups:read`
   - `im:history`, `im:read`
   - `mpim:history`, `mpim:read`
   - `users:read`

## 2. Configure Events API (Real-Time Ingestion)

1. Enable **Event Subscriptions** and set Request URL to:
   - `https://<your-api-domain>/api/v1/integrations/slack/events`
2. Subscribe to **events on behalf of users** (as applicable): `message.channels`, `message.groups`, `message.im`, `message.mpim`, `app_mention`.

## 3. Environment Variables (Never Commit Secrets)

```bash
SLACK_CLIENT_ID=<your-slack-client-id>
SLACK_CLIENT_SECRET=<your-slack-client-secret>
SLACK_SIGNING_SECRET=<your-slack-signing-secret>
```

## 4. Rate Limits & Coverage

- Slack `conversations.list` and `conversations.history` are Tier 2/3 rate-limited. HTTP `429 Retry-After` triggers `PARTIALLY_SYNCED` preservation and delayed worker retry.
- InterruptIQ only accesses conversations permitted by the granted user scopes.
