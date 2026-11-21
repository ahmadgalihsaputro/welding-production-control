ALTER TABLE "MaterialRequest" ADD COLUMN "line" TEXT;
ALTER TABLE "MaterialRequest" ADD COLUMN "stockMovedAtScan" BOOLEAN NOT NULL DEFAULT false;
