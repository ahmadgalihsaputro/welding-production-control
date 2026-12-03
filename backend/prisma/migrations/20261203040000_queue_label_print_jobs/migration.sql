-- CreateTable
CREATE TABLE "QueuePrintJob" (
    "id" TEXT NOT NULL,
    "queueItemId" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "line" TEXT,
    "targetShift" INTEGER,
    "printerId" TEXT NOT NULL,
    "printerName" TEXT NOT NULL,
    "printedBy" TEXT NOT NULL,
    "printedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueuePrintJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QueuePrintJob_queueItemId_idx" ON "QueuePrintJob"("queueItemId");

-- CreateIndex
CREATE INDEX "QueuePrintJob_createdAt_idx" ON "QueuePrintJob"("createdAt");
