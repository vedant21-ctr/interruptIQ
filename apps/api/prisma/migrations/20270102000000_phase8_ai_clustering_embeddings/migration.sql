-- Phase 8: Enable pgvector extension when available, add neural embedding & cluster columns
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;

CREATE TABLE IF NOT EXISTS "NotificationCluster" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "providerGroupKey" TEXT,
  "centroid" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
  "modelVersion" TEXT NOT NULL,
  "memberCount" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationCluster_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationCluster_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "Event"
  ADD COLUMN IF NOT EXISTS "embedding" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
  ADD COLUMN IF NOT EXISTS "embeddingVersion" TEXT,
  ADD COLUMN IF NOT EXISTS "aiClassification" JSONB,
  ADD COLUMN IF NOT EXISTS "clusterId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Event_clusterId_fkey'
  ) THEN
    ALTER TABLE "Event"
      ADD CONSTRAINT "Event_clusterId_fkey"
      FOREIGN KEY ("clusterId") REFERENCES "NotificationCluster"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Event_userId_clusterId_idx" ON "Event"("userId", "clusterId");
CREATE INDEX IF NOT EXISTS "NotificationCluster_userId_updatedAt_idx" ON "NotificationCluster"("userId", "updatedAt");
CREATE INDEX IF NOT EXISTS "NotificationCluster_userId_providerGroupKey_idx" ON "NotificationCluster"("userId", "providerGroupKey");
