-- Idempotency for plain part-number scans: one client transaction id maps to one scan event.
ALTER TABLE "KanbanScanEvent" ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "KanbanScanEvent_idempotencyKey_key" ON "KanbanScanEvent"("idempotencyKey");
