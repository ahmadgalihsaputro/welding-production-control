-- Stage 4 production allocation fields on WeeklyProductionPlanDay.
-- Per Stage 1 §13: normal/overtime/total spare must be stored per shift (S1 and S2).
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s1NormalMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s1OvertimeMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s1NormalSpareMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s1OvertimeSpareMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s1TotalSpareMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s2NormalMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s2OvertimeMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s2NormalSpareMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s2OvertimeSpareMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "s2TotalSpareMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "overloadMinutes" INTEGER;
ALTER TABLE "WeeklyProductionPlanDay" ADD COLUMN "backlogPcs" INTEGER NOT NULL DEFAULT 0;

-- Add hasOverload flag to WeeklyProductionPlan
ALTER TABLE "WeeklyProductionPlan" ADD COLUMN "hasOverload" BOOLEAN NOT NULL DEFAULT false;
