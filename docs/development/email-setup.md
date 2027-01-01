# Transactional Email Setup

## Local Development (Mailpit)

`docker-compose.yml` includes `interrupt-iq-mailpit` (`axllent/mailpit:latest`):

- **SMTP:** `mailpit:1025` (inside Docker) / `localhost:1025` (from host)
- **Web UI & API:** `http://localhost:8025` (inspect verification and password reset emails locally)

## Production Environment Variables

```bash
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_USER=<smtp-username>
SMTP_PASS=<smtp-password>
SMTP_FROM="InterruptIQ <no-reply@your-domain.com>"
SMTP_SECURE=false
FRONTEND_URL="https://your-domain.com"
VITE_CANONICAL_BASE_URL="https://your-domain.com"
```

If `SMTP_HOST` is unset in production, `/auth/verify-email/request` and `/auth/forgot-password` return `503 EmailServiceUnavailable` rather than faking delivery.
