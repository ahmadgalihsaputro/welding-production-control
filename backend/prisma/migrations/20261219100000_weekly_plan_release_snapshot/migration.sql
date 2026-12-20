BEGIN;

ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "allocationSnapshot" JSONB;
ALTER TABLE "QueueItem" ADD COLUMN "productionDate" DATE;

COMMIT;
