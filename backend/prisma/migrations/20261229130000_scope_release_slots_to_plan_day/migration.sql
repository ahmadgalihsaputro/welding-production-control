BEGIN;

CREATE UNIQUE INDEX "WeeklyPlanReleaseSlot_planDayId_productionDate_targetShift_key"
ON "WeeklyPlanReleaseSlot"("planDayId", "productionDate", "targetShift");

DROP INDEX "WeeklyPlanReleaseSlot_partNumber_productionDate_targetShift_key";

COMMIT;
