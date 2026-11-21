-- Idempotency key for retried supplier scans. Multiple NULLs stay allowed.
ALTER TABLE "MaterialRequest" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "MaterialRequest_idempotencyKey_key" ON "MaterialRequest"("idempotencyKey");
