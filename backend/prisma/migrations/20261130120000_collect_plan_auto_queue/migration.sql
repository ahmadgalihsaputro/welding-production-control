-- CreateTable
CREATE TABLE "CollectPlan" (
    "id" TEXT NOT NULL,
    "collectDate" DATE NOT NULL,
    "deliveryDate" DATE,
    "period" INTEGER,
    "collectShift" INTEGER NOT NULL,
    "line" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "planPcs" INTEGER NOT NULL,
    "planKanban" INTEGER NOT NULL,
    "qtyPerKanbanAtPlan" INTEGER NOT NULL,
    "scannedPcs" INTEGER NOT NULL DEFAULT 0,
    "scannedKanban" INTEGER NOT NULL DEFAULT 0,
    "overPcs" INTEGER NOT NULL DEFAULT 0,
    "overKanban" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'active',
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollectPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KanbanScanEvent" (
    "id" TEXT NOT NULL,
    "kanbanId" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "qtyPcs" INTEGER NOT NULL,
    "scanAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceShift" INTEGER NOT NULL,
    "targetShift" INTEGER NOT NULL,
    "targetDate" DATE NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "actorKind" TEXT NOT NULL,
    "scannerDeviceId" TEXT,
    "source" TEXT NOT NULL,
    "collectPlanId" TEXT,
    "queueItemId" TEXT,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KanbanScanEvent_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ProductionRequest" ADD COLUMN     "kanbanId" TEXT;

-- AlterTable
ALTER TABLE "QueueItem" ADD COLUMN     "kanbanId" TEXT,
ADD COLUMN     "collectPlanId" TEXT,
ADD COLUMN     "collectDate" DATE,
ADD COLUMN     "planStatus" TEXT,
ADD COLUMN     "scanEventId" TEXT;

-- AlterTable
ALTER TABLE "CompletedBox" ADD COLUMN     "kanbanId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "CollectPlan_collectDate_collectShift_line_partNumber_key" ON "CollectPlan"("collectDate", "collectShift", "line", "partNumber");

-- CreateIndex
CREATE INDEX "CollectPlan_collectDate_collectShift_line_idx" ON "CollectPlan"("collectDate", "collectShift", "line");

-- CreateIndex
CREATE INDEX "KanbanScanEvent_kanbanId_idx" ON "KanbanScanEvent"("kanbanId");

-- CreateIndex
CREATE INDEX "KanbanScanEvent_scanAt_idx" ON "KanbanScanEvent"("scanAt");

-- CreateIndex
CREATE INDEX "KanbanScanEvent_collectPlanId_idx" ON "KanbanScanEvent"("collectPlanId");

-- Partial unique: only rows with a known kanbanId are unique.
CREATE UNIQUE INDEX "QueueItem_kanbanId_key" ON "QueueItem"("kanbanId") WHERE "kanbanId" IS NOT NULL;

-- Partial unique: only rows with a known kanbanId are unique.
CREATE UNIQUE INDEX "CompletedBox_kanbanId_key" ON "CompletedBox"("kanbanId") WHERE "kanbanId" IS NOT NULL;

-- CreateIndex
CREATE INDEX "KanbanScanEvent_outcome_kanbanId_idx" ON "KanbanScanEvent"("outcome", "kanbanId");

-- AddForeignKey
ALTER TABLE "CollectPlan" ADD CONSTRAINT "CollectPlan_partNumber_fkey" FOREIGN KEY ("partNumber") REFERENCES "ProductionPart"("partNumber") ON DELETE RESTRICT ON UPDATE CASCADE;
