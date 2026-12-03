CREATE TYPE "QueuePrintStatus" AS ENUM ('pending', 'printing', 'printed', 'unknown');

ALTER TABLE "QueueItem"
ADD COLUMN "printStatus" "QueuePrintStatus" NOT NULL DEFAULT 'pending';

ALTER TABLE "QueuePrintJob"
ADD COLUMN "kanbanCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "labelQuantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "spoolStatus" TEXT NOT NULL DEFAULT 'spooled',
ADD COLUMN "failureReason" TEXT;

CREATE UNIQUE INDEX "QueuePrintJob_idempotencyKey_key" ON "QueuePrintJob"("idempotencyKey");
