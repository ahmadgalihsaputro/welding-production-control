-- CreateTable
CREATE TABLE "WeeklyProductionPlan" (
    "id" TEXT NOT NULL,
    "planNumber" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "productionStart" DATE,
    "productionEnd" DATE,
    "workingDays" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "previousRevisionId" TEXT,
    "notes" TEXT,
    "cancelReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByName" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeeklyProductionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyProductionPlanLine" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "customerCollectQty" INTEGER NOT NULL,
    "qtyPerKanban" INTEGER NOT NULL,
    "qtyPerKanbanSource" TEXT NOT NULL,
    "kanbanRequired" INTEGER NOT NULL,
    "remainderPcs" INTEGER NOT NULL,
    "cycleTimeSeconds" DOUBLE PRECISION,
    "cycleTimeUnit" TEXT NOT NULL DEFAULT 'seconds_per_piece',
    "masterDataStatus" TEXT NOT NULL,
    "masterDataIssues" JSONB,
    "availableStockPcs" INTEGER,
    "safetyStockPcs" INTEGER,
    "netRequirementPcs" INTEGER,
    "totalProductionSeconds" DOUBLE PRECISION,
    "totalProductionMinutes" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeeklyProductionPlanLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyProductionPlanDay" (
    "id" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "collectDate" DATE NOT NULL,
    "customerCollectQty" INTEGER NOT NULL,
    "plannedKanban" INTEGER NOT NULL,
    "partialPcs" INTEGER NOT NULL DEFAULT 0,
    "cumulativeQty" INTEGER NOT NULL,
    "productionDate" DATE,
    "targetShift" INTEGER,
    "plannedQtyPcs" INTEGER,
    "allocationStatus" TEXT,
    "releaseKey" TEXT,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeeklyProductionPlanDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyProductionPlan_previousRevisionId_key" ON "WeeklyProductionPlan"("previousRevisionId");

-- CreateIndex
CREATE INDEX "WeeklyProductionPlan_status_idx" ON "WeeklyProductionPlan"("status");

-- CreateIndex
CREATE INDEX "WeeklyProductionPlan_periodStart_idx" ON "WeeklyProductionPlan"("periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyProductionPlan_planNumber_revision_key" ON "WeeklyProductionPlan"("planNumber", "revision");

-- CreateIndex
CREATE INDEX "WeeklyProductionPlanLine_partNumber_idx" ON "WeeklyProductionPlanLine"("partNumber");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyProductionPlanLine_planId_partNumber_key" ON "WeeklyProductionPlanLine"("planId", "partNumber");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyProductionPlanDay_releaseKey_key" ON "WeeklyProductionPlanDay"("releaseKey");

-- CreateIndex
CREATE INDEX "WeeklyProductionPlanDay_collectDate_idx" ON "WeeklyProductionPlanDay"("collectDate");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyProductionPlanDay_lineId_collectDate_key" ON "WeeklyProductionPlanDay"("lineId", "collectDate");

-- AddForeignKey
ALTER TABLE "WeeklyProductionPlan" ADD CONSTRAINT "WeeklyProductionPlan_previousRevisionId_fkey" FOREIGN KEY ("previousRevisionId") REFERENCES "WeeklyProductionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyProductionPlanLine" ADD CONSTRAINT "WeeklyProductionPlanLine_planId_fkey" FOREIGN KEY ("planId") REFERENCES "WeeklyProductionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyProductionPlanLine" ADD CONSTRAINT "WeeklyProductionPlanLine_partNumber_fkey" FOREIGN KEY ("partNumber") REFERENCES "ProductionPart"("partNumber") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyProductionPlanDay" ADD CONSTRAINT "WeeklyProductionPlanDay_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "WeeklyProductionPlanLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
