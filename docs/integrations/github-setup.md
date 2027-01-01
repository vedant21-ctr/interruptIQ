# GitHub Integration Setup Guide

## Supported Authentication Method

InterruptIQ connects to personal GitHub notifications using a **GitHub Classic Personal Access Token (PAT)** with the `notifications` scope.

### Why Classic PATs?

Per GitHub's official REST API documentation (`GET /notifications`), personal notification thread retrieval is supported for Classic Personal Access Tokens with `notifications` (or `repo`) scope. **Fine-grained Personal Access Tokens (`github_pat_*`), GitHub App user access tokens, and GitHub App installation tokens are not supported** by the `/notifications` endpoint and are rejected during validation.

## Minimum Permissions

- Required scope: `notifications` (read-only usage within InterruptIQ; do not grant `repo` unless intentionally desired, and InterruptIQ never fetches repository source code or performs write actions).

## Connecting Your Account

1. Navigate to [GitHub Token Settings](https://github.com/settings/tokens) and create a Classic Personal Access Token with only the `notifications` scope.
2. In InterruptIQ, go to **Integrations** (`/app/integrations`).
3. Paste the token into the password-masked **Classic Personal Access Token** field and click **Connect GitHub**.
4. InterruptIQ validates the token against `GET https://api.github.com/user` and checks `x-oauth-scopes`, encrypts the token with AES-256-GCM (`v1:<keyId>:...`), clears browser input state, and queues an initial notification sync.

## Revoking Access

- Click **Disconnect** in InterruptIQ (`/app/integrations`) to delete the encrypted credential and remove scheduled background polling jobs.
- Revoke the token on GitHub at [GitHub Token Settings](https://github.com/settings/tokens).
