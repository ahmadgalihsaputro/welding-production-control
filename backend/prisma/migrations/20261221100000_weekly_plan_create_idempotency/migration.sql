ALTER TABLE "WeeklyProductionPlan"
ADD COLUMN "createRequestId" TEXT,
ADD COLUMN "createRequestFingerprint" TEXT;

CREATE UNIQUE INDEX "WeeklyProductionPlan_createRequestId_key"
ON "WeeklyProductionPlan"("createRequestId");

ALTER TABLE "WeeklyProductionPlanLine"
ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "WeeklyProductionPlanDay"
ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
