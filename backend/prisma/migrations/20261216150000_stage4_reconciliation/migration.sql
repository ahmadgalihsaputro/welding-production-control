-- Stage 4 reconciliation migration
-- Adds approval fields to WeeklyProductionPlan and fixes backlogPcs nullability.
-- These changes were previously applied via prisma db execute on the test database.
-- This migration captures them in the migration history so a fresh database
-- can be built correctly from migrations.

-- 1. Add approval fields to WeeklyProductionPlan
ALTER TABLE "WeeklyProductionPlan"
  ADD COLUMN IF NOT EXISTS "approvalReason" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvedById" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedOverload" BOOLEAN;

-- 2. Add index on approvedById for query performance
CREATE INDEX IF NOT EXISTS "WeeklyProductionPlan_approvedById_idx"
  ON "WeeklyProductionPlan"("approvedById");

-- 3. Fix backlogPcs nullability on WeeklyProductionPlanDay
-- Migration 20261212000000_add_stage4_allocation_fields created it as NOT NULL DEFAULT 0
-- Schema defines it as Int? @default(0) (nullable with default)
-- Drop NOT NULL constraint to match schema
ALTER TABLE "WeeklyProductionPlanDay"
  ALTER COLUMN "backlogPcs" DROP NOT NULL;

-- Note: QueueItem_no_seq was already added in migration 20261216090000_queue_item_no_sequence
-- No action needed for the sequence.