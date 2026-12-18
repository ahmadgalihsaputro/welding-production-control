# Stage 4 — Migration Reconciliation Report

Tanggal: 2026-12-16
Lingkup: Rekonsiliasi migration Stage 4 (Approval, Release, QueueItem Numbering)
agar seluruh schema tercatap dalam history migration.
Sifat: hanya database test `wpc_test_20261212`; tanpa migration produksi,
tanpa commit, tanpa push.
Gate `STAGE4_PERSIST_ACTIVATED = false` tetap.

## 1. Gap yang Ditemukan

Sebelum rekonsiliasi, database test `wpc_test_20261212` sudah lengkap
(karena perubahan diterapkan via `prisma db execute`), tetapi **history migration**
tidak merefleksikan:

| Gap | Detail | Dampak |
|---|---|---|
| Approval fields | 5 kolom pada `WeeklyProductionPlan`: `approvalReason`, `approvedAt`, `approvedById`, `approvedByName`, `approvedOverload` | Database baru dari migration tidak punya kolom approval; approve/release gagal |
| Index `approvedById` | `WeeklyProductionPlan_approvedById_idx` | Query filter by approver lambat |
| `backlogPcs` nullability | Migration `20261212000000` membuat `INTEGER NOT NULL DEFAULT 0`; schema Prisma `Int? @default(0)` | Database baru menolak `backlogPcs = null` |
| Sequence `QueueItem_no_seq` | Sudah ada migration `20261216090000_queue_item_no_sequence` | Sudah tercatat, tidak perlu ditambahkan |

## 2. Migration Rekonsiliasi Baru

File: `backend/prisma/migrations/20261216150000_stage4_reconciliation/migration.sql`

```sql
-- Stage 4 reconciliation migration
-- Adds approval fields to WeeklyProductionPlan and fixes backlogPcs nullability.
-- These changes were previously applied via prisma db execute on the test database.
-- This migration captures them in the migration history so a fresh database
-- can be built correctly from migrations.

-- 1. Add approval fields to WeeklyProductionPlan
ALTER TABLE "WeeklyProductionPlan"
  ADD COLUMN IF NOT EXISTS "approvalReason" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvedById" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedOverload" BOOLEAN;

-- 2. Add index on approvedById for query performance
CREATE INDEX IF NOT EXISTS "WeeklyProductionPlan_approvedById_idx"
  ON "WeeklyProductionPlan"("approvedById");

-- 3. Fix backlogPcs nullability on WeeklyProductionPlanDay
-- Migration 20261212000000_add_stage4_allocation_fields created it as NOT NULL DEFAULT 0
-- Schema defines it as Int? @default(0) (nullable with default)
-- Drop NOT NULL constraint to match schema
ALTER TABLE "WeeklyProductionPlanDay"
  ALTER COLUMN "backlogPcs" DROP NOT NULL;

-- Note: QueueItem_no_seq was already added in migration 20261216090000_queue_item_no_sequence
-- No action needed for the sequence.
```

Sifat: **additive only**. Menggunakan `IF NOT EXISTS` / `DROP NOT NULL` yang aman
karena kolom sudah ada dan datanya kompatibel.

## 3. Verifikasi pada Test Database

### 3.1 Apply Migration

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public'
npx prisma migrate deploy
```

Hasil: **30 migrations applied**, termasuk `20261216150000_stage4_reconciliation`.

### 3.2 Schema Diff

```powershell
npx prisma migrate diff --from-url $env:DATABASE_URL --to-schema-datamodel prisma/schema.prisma --script
```

Hasil: **empty migration** — database test benar-benar cocok dengan schema Prisma.

### 3.3 Struktur Tabel Terverifikasi

| Tabel | Kolom/Kunci | Status |
|---|---|---|
| `WeeklyProductionPlan` | 5 approval fields | ✅ Ada, nullable |
| `WeeklyProductionPlan` | `approvedById_idx` | ✅ Ada |
| `WeeklyProductionPlanDay` | `backlogPcs` nullable, default 0 | ✅ `is_nullable: YES` |
| `WeeklyProductionPlanDay` | `releaseKey` unique | ✅ Ada |
| `QueueItem` | Sequence `QueueItem_no_seq` | ✅ `last_value=1867` |

## 4. Migration History

Test DB (`wpc_test_20261212`): **30/30 applied** (termasuk reconciliation + sequence)

Produksi (`wpc`): **27/27 applied** (berhenti di `20261211042903_add_weekly_production_plan`)

Tidak ada migration history yang diubah manual. Migration baru diterapkan via
`prisma migrate deploy` normal.

## 5. Full Regression Test Results

| Suite | Hasil |
|---|---|
| Queue numbering regression | 12/12 lulus |
| Verify cycle times | 2/2 lulus |
| Approval & Release HTTP | 21/21 lulus |
| Persistence HTTP | 10/10 lulus |
| Persistence service | 5/5 lulus |
| Backend unit | 280/280 lulus |
| **Full DB suite (serial)** | **258/258 lulus**, 0 fail |
| Backend typecheck | lulus |
| Frontend tests | 268/268 lulus |
| Frontend typecheck | lulus |
| Frontend build | lulus |

Test body benar-benar dijalankan (bukan gagal pada before hook).

## 6. Audit Database Pasca-Test

| Pemeriksaan | Hasil |
|---|---|
| `QueueItem` test DB | 0 baris |
| Fixture `QNO-%` / `CYCLE-VERIFY-%` | 0 di `ProductionPart`, `StockItem`, weekly plan |
| Sequence `QueueItem_no_seq` | ada, `last_value = 1867`, `is_called = true` |
| Migration test DB | 30/30, termasuk reconciliation + sequence |
| `wpc` produksi | **tidak disentuh**; 5 QueueItem, max `no = 5`; 27 migrations |

## 7. Risiko Tersisa

1. **Restore database.** Jika `wpc` dipulihkan dari backup setelah sequence
   dibuat, sequence harus di-`setval` ke `MAX(no)` lagi. Tambahkan ke runbook.
2. **Reorder/archive.** `no` adalah nomor urut tampilan; reorder memadatkan
   nomor item aktif dan dapat memakai kembali nomor item archived.
3. **Gap produksi.** Database produksi `wpc` masih belum memiliki:
   - 5 kolom approval + index
   - `backlogPcs` nullable
   - Sequence `QueueItem_no_seq`
   Migration produksi hanya diterapkan setelah persetujuan eksplisit.
4. **Relation `approvedById` → `User`.** Schema hanya punya index, tidak ada
   foreign key. Jika diperlukan, tambahkan migration terpisah.

## 8. File yang Berubah (Status Git)

```
M backend/prisma/schema.prisma                    (tidak berubah sejak sebelumnya)
A backend/prisma/migrations/20261216090000_queue_item_no_sequence/migration.sql
A backend/prisma/migrations/20261216150000_stage4_reconciliation/migration.sql
M backend/src/lib/queue.ts
M backend/src/services/productionPlanning.service.ts
M backend/tests/db/queueNumbering.test.ts
M backend/tests/db/verifyCycleTimes.test.ts
M docs/superpowers/weekly-production-planning/PROGRESS.md
M docs/superpowers/weekly-production-planning/NEXT-STEP.md
M docs/superpowers/weekly-production-planning/STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md
M docs/superpowers/weekly-production-planning/STAGE4-APPROVAL-RELEASE-VERIFICATION.md
M docs/superpowers/weekly-production-planning/STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md
A docs/superpowers/weekly-production-planning/STAGE4-MIGRATION-RECONCILIATION-REPORT.md
```

Tidak ada perubahan pada database produksi, `.env`, `DATABASE_URL`, atau Master Data.
Tidak ada commit atau push.