CREATE TABLE "WeeklyPlanReleaseSlot" (
    "id" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "productionDate" DATE NOT NULL,
    "targetShift" INTEGER NOT NULL,
    "planDayId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyPlanReleaseSlot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeeklyPlanReleaseSlot_partNumber_productionDate_targetShift_key"
ON "WeeklyPlanReleaseSlot"("partNumber", "productionDate", "targetShift");

CREATE INDEX "WeeklyPlanReleaseSlot_planDayId_idx"
ON "WeeklyPlanReleaseSlot"("planDayId");

ALTER TABLE "WeeklyPlanReleaseSlot"
ADD CONSTRAINT "WeeklyPlanReleaseSlot_partNumber_fkey"
FOREIGN KEY ("partNumber") REFERENCES "ProductionPart"("partNumber")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WeeklyPlanReleaseSlot"
ADD CONSTRAINT "WeeklyPlanReleaseSlot_planDayId_fkey"
FOREIGN KEY ("planDayId") REFERENCES "WeeklyProductionPlanDay"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "QueueItem"
ADD COLUMN "weeklyPlanReleaseSlotId" TEXT;

CREATE INDEX "QueueItem_weeklyPlanReleaseSlotId_idx"
ON "QueueItem"("weeklyPlanReleaseSlotId");

ALTER TABLE "QueueItem"
ADD CONSTRAINT "QueueItem_weeklyPlanReleaseSlotId_fkey"
FOREIGN KEY ("weeklyPlanReleaseSlotId") REFERENCES "WeeklyPlanReleaseSlot"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
