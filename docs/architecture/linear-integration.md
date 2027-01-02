# Linear Integration Architecture

## 1. Overview

The Linear integration (`apps/api/src/modules/integrations/linear/`) follows InterruptIQ's `IntegrationAdapter` contract, AES-256-GCM credential encryption, Redis OAuth state + PKCE (`S256`) binding, and BullMQ worker scheduling (`linear.initial_sync`, `linear.incremental_sync`).

---

## 2. GraphQL Synchronization Pipeline

- **Endpoint:** `https://api.linear.app/graphql` with a 15-second `AbortSignal.timeout`.
- **Bounded Queries:** Fetches paginated `notifications` and `viewer.assignedIssues` (`first: 50`, `MAX_PAGES = 5`, `MAX_ITEMS = 150`) filtered by `since` (`updatedAt >= since` / `createdAt >= since`).
- **Deduplication:** Assigned issues already represented by a notification in the same sync pass are skipped; persisted events use deterministic `providerEventId` (`linear:<workspaceId>:<notificationId>` or `linear:<workspaceId>:issue:<issueId>:<updatedAt>`).
- **Cursor Persistence:** `syncCursor` (ISO timestamp) advances **only after** all normalized events are persisted and **only when** `!partial`.

---

## 3. Project Attention Intelligence

- `normalizeLinearNotification` and `normalizeLinearAssignedIssue` preserve issue identifier, title, priority (`0–4`), state name/type, due date, and safe `https://linear.app/...` URLs while sanitizing untrusted text.
- Urgency signals are reserved for `Urgent` (`priority === 1`), due dates within 24 hours on open issues, or direct mentions containing incident/urgent keywords; routine status/backlog updates are not over-escalated.
- `AiIntelligenceService` groups related activity by `linear:issue:<issueId>` with `evidenceType: 'provider_metadata'`.
