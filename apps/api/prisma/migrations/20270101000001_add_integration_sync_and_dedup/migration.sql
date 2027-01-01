-- Additive migration for Phase 3 real integrations, deduplication, and sync metadata
ALTER TABLE "Event"
  ADD COLUMN IF NOT EXISTS "providerEventId" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryId" TEXT,
  ADD COLUMN IF NOT EXISTS "ingestionMode" TEXT NOT NULL DEFAULT 'manual';

CREATE UNIQUE INDEX IF NOT EXISTS "Event_userId_providerEventId_key" ON "Event"("userId", "providerEventId");
CREATE INDEX IF NOT EXISTS "Event_userId_timestamp_idx" ON "Event"("userId", "timestamp");
CREATE INDEX IF NOT EXISTS "Event_userId_source_timestamp_idx" ON "Event"("userId", "source", "timestamp");

ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "workspaceExternalId" TEXT,
  ADD COLUMN IF NOT EXISTS "enterpriseId" TEXT,
  ADD COLUMN IF NOT EXISTS "accountLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "lastErrorCode" TEXT,
  ADD COLUMN IF NOT EXISTS "syncState" JSONB;

CREATE INDEX IF NOT EXISTS "IntegrationConnection_provider_workspaceExternalId_status_idx"
  ON "IntegrationConnection"("provider", "workspaceExternalId", "status");
CREATE INDEX IF NOT EXISTS "IntegrationConnection_provider_providerAccountId_idx"
  ON "IntegrationConnection"("provider", "providerAccountId");
