CREATE TABLE "WeeklyPlanHistoryEvent" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "changes" JSONB NOT NULL,

    CONSTRAINT "WeeklyPlanHistoryEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeeklyPlanHistoryEvent_planId_revision_key"
ON "WeeklyPlanHistoryEvent"("planId", "revision");

CREATE INDEX "WeeklyPlanHistoryEvent_planId_occurredAt_idx"
ON "WeeklyPlanHistoryEvent"("planId", "occurredAt");

ALTER TABLE "WeeklyPlanHistoryEvent"
ADD CONSTRAINT "WeeklyPlanHistoryEvent_planId_fkey"
FOREIGN KEY ("planId") REFERENCES "WeeklyProductionPlan"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
