-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "QueueType" ADD VALUE 'Press_Part';
ALTER TYPE "QueueType" ADD VALUE 'Child_Part';
ALTER TYPE "QueueType" ADD VALUE 'Bolt';
ALTER TYPE "QueueType" ADD VALUE 'Nut';
