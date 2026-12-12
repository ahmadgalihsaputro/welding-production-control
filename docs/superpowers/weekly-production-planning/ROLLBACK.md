# Rollback — Weekly Production Planning Assy

Rencana ini berlaku untuk stage 1–8. Stage 0 hanya dokumentasi, rollback = hapus folder dokumen.

## Prinsip

- Tidak ada perubahan yang tidak bisa dibatalkan tanpa kehilangan data operasional.
- Tidak ada `git reset --hard`, `TRUNCATE`, atau hapus histori.
- Perubahan collect scan (Stage 7) harus bisa dimatikan tanpa deploy ulang jika memungkinkan.

## Rollback per jenis perubahan

### 2a. Stage 2 — Stock baseline (2026-12-11)

Tidak ada schema atau migration. Rollback hanya source:

```text
git checkout -- backend/src/routes/inventory.ts
git checkout -- backend/src/lib/stock.ts
git checkout -- backend/package.json
git checkout -- frontend/src/lib/inventoryApi.ts
git checkout -- frontend/src/App.tsx
git checkout -- frontend/src/data/navigation.ts
```

Hapus file baru:

```text
backend/tests/unit/stockAdjustment.test.ts
backend/tests/db/stockAdjustmentConcurrency.test.ts
backend/tests/db/stockAdjustmentHttp.test.ts
backend/tests/helpers/testDbGuard.ts
backend/tests/helpers/printTestDb.ts
backend/tests/helpers/stage2Fixtures.ts
backend/tests/helpers/stage2Server.ts
frontend/src/pages/inventory/StockBaselinePage.tsx
frontend/src/lib/stockBaseline.ts
frontend/tests/stockBaselineSafety.test.ts
```

Pemindahan test ke `tests/unit` dan `tests/db` (2026-12-11) dikembalikan dengan:

```text
git checkout -- backend/tests
```

lalu hapus folder `backend/tests/unit`, `backend/tests/db`, `backend/tests/helpers`
setelah file asli dipulihkan.

Efek bila di-rollback:

- Endpoint adjustment kembali menerima admin dan leader, tanpa idempotency key.
- Menu dan halaman Stock Baseline hilang.
- `LedgerEntry` dan `AuditLog` yang sudah terlanjur dibuat TIDAK dihapus.
  Koreksi data operasional memakai alur reversal yang ada (admin, beralasan),
  bukan delete langsung.
- `buffer`, `safetyStock`, `maxStore`, dan workflow Collect tidak terpengaruh.
- Rollback tidak boleh memakai cleanup test atau delete `TEST-*` otomatis.
  Bila ada sisa record test, laporkan dulu ke pengguna.
- Tanpa guard `tests/helpers/testDbGuard.ts`, `npm run test:db` akan berhenti
  karena file `tests/db` dihapus. Jangan mengembalikan `npm test` lama yang
  menjalankan semua test tanpa guard.

### 2b. Database test Stage 2 (2026-12-11)

- Database `wpc_test_20261211_ca4e0e` sudah dihapus setelah verifikasi.
  Tidak ada database test yang tertinggal.
- Bila run berikutnya membuat database test baru, hapus hanya database dengan
  nama persis `wpc_test_<run-id>` milik run tersebut, setelah semua koneksi
  ditutup. Jangan memakai wildcard.
- Jangan pernah menjalankan `DROP DATABASE wpc`.
- Migration test hanya diterapkan ke database test; tidak ada migration baru di
  repository.

### 2c. Stage 4 — allocation fields dan persistence (2026-12-12)

Schema: `backend/prisma/migrations/20261212000000_add_stage4_allocation_fields/`
(aditif, kolom nullable/default, belum diterapkan ke produksi).

Rollback source:

```text
git checkout -- backend/prisma/schema.prisma
git checkout -- backend/src/services/productionPlanning.service.ts
git checkout -- backend/src/routes/weeklyPlan.ts
```

Hapus file baru:

```text
backend/tests/unit/persistMapping.test.ts
backend/tests/unit/stage4Performance.test.ts
backend/tests/db/stage4Persist.test.ts
backend/prisma/migrations/20261212000000_add_stage4_allocation_fields/
backend/verify-stage4.ts
```

Rollback migration (HANYA di database test `wpc_test_*`, tidak pernah di `wpc`):

```sql
ALTER TABLE "WeeklyProductionPlanDay"
  DROP COLUMN IF EXISTS "s1NormalMinutes",
  DROP COLUMN IF EXISTS "s1OvertimeMinutes",
  DROP COLUMN IF EXISTS "s1NormalSpareMinutes",
  DROP COLUMN IF EXISTS "s1OvertimeSpareMinutes",
  DROP COLUMN IF EXISTS "s1TotalSpareMinutes",
  DROP COLUMN IF EXISTS "s2NormalMinutes",
  DROP COLUMN IF EXISTS "s2OvertimeMinutes",
  DROP COLUMN IF EXISTS "s2NormalSpareMinutes",
  DROP COLUMN IF EXISTS "s2OvertimeSpareMinutes",
  DROP COLUMN IF EXISTS "s2TotalSpareMinutes",
  DROP COLUMN IF EXISTS "overloadMinutes",
  DROP COLUMN IF EXISTS "backlogPcs";
ALTER TABLE "WeeklyProductionPlan" DROP COLUMN IF EXISTS "hasOverload";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261212000000_add_stage4_allocation_fields';
```

Insiden 2026-12-12 (ditangani): `prisma migrate deploy` sempat terlanjur
menjalankan migration Stage 4 ke DB produksi `wpc` karena perintah membaca
`DATABASE_URL` dari `.env`, bukan `WPC_TEST_DATABASE_URL`. Dampak: kolom baru
saja, semua tabel weekly kosong (0 baris), tidak ada data hilang. Kolom sudah
di-drop dan record `_prisma_migrations` dihapus, sehingga produksi kembali ke
state Stage 3. Migration produksi tetap menunggu persetujuan eksplisit.

### 1. Dokumen

Hapus folder:

```text
docs/superpowers/weekly-production-planning/
```

Tidak ada dampak ke aplikasi.

### 2. Source code

Kembalikan file yang diubah dengan `git checkout -- <path>` satu per satu.
Jangan memakai reset menyeluruh. Catat daftar file di `CHANGELOG.md`.

### 3. Schema baru (tabel weekly plan)

- Tabel baru bersifat aditif. Biarkan tabel kosong bila fitur dimatikan.
- Jangan `DROP TABLE` selama data operasional masih mungkin dirujuk.
- Migration down hanya di database uji.

### 4. Perubahan data Master (cycle time, overtime shift)

- Simpan nilai sebelum dan sesudah di `AuditLog` dan ledger bila relevan.
- Perbaikan harus dapat diulang (idempotent).
- Jangan mengubah data tanpa persetujuan pengguna.

### 5. Release antrean dari weekly plan

- Release harus idempotent dengan kunci unik plan + revisi + line + shift.
- Rollback release: batalkan HANYA antrean yang belum dicetak dan belum menyentuh stok.
- Antrean yang sudah tercetak/Store In tidak dihapus; pakai alur koreksi yang ada
  (cancel/restore) dengan audit.

### 6. Collect transition (Stage 7)

- Feature flag menentukan alur lama atau baru.
- Matikan flag = kembali ke alur collect scan yang membuat antrean.
- Jangan menghapus data scan atau antrean yang sudah ada.

## Urutan rollback saat insiden

1. Matikan fitur baru (flag atau revert route).
2. Hentikan proses yang menulis data.
3. Periksa `AuditLog`, `LedgerEntry`, dan `QueueItem` untuk dampak.
4. Pulihkan state dengan alur resmi (cancel/restore/adjustment), bukan SQL langsung.
5. Jalankan test regresi: scan collect, idempotency, Store Out, print Store In.
6. Catat kejadian di `CHANGELOG.md` dan `PROGRESS.md`.

## Larangan

- Jangan memakai `apply-fixes.ts` atau `apply-fixes-remaining.ts`.
- Jangan menjalankan migration pada database produksi tanpa persetujuan.
- Jangan menghapus ledger atau audit.
- Jangan mengganti `DATABASE_URL`.
- Untuk migration database test, JANGAN andalkan `WPC_TEST_DATABASE_URL` —
  `prisma migrate deploy` hanya membaca `DATABASE_URL`. Override `DATABASE_URL`
  secara eksplisit ke `wpc_test_*` untuk satu perintah, lalu kembalikan.

### Test DB dan test server (mulai 2026-12-12)

- Test DB hanya dijalankan dengan `WPC_TEST_DB=1` dan `WPC_TEST_DATABASE_URL`
  yang menunjuk database bernama `wpc_test_*` di host loopback.
- `tests/helpers/testDbGuard.ts` wajib di-import paling awal. Guard menolak
  (exit 1) sebelum PrismaClient dibuat jika env salah, host bukan loopback,
  atau nama database di luar pola `wpc_test_*`.
- Test HTTP di `tests/db` wajib memakai `startTestServer()` dari
  `tests/helpers/testServer.ts`. Helper itu mempreflight `current_database()`
  lewat PrismaClient milik aplikasi sebelum listen, lalu memakai port ephemeral.
- Dilarang hardcode `127.0.0.1:4000` / `localhost:4000` di file test. Backend
  dev di port 4000 memakai database produksi `wpc`.
- Dilarang menjalankan full `npm run test:db` default (paralel) terhadap satu
  database bersama. Full suite hanya boleh dengan
  `tsx --test --test-concurrency=1 --test-timeout=120000 tests/db/*.test.ts`,
  setelah preflight OK.
- Jangan menghapus database test di dalam test. Database test
  `wpc_test_<run-id>` dibuat dan dihapus manual di luar suite, dengan instruksi
  terpisah. `wpc_test_20261212` saat ini sengaja dipertahankan (2 baris
  `ShiftConfig` fixture).
- Salinan backup project sebelum perubahan besar disimpan di luar repository:
  `C:\Users\HP ENVY\Downloads\BUILD\_backup\wpc-<timestamp>` (exclude
  `node_modules`/`dist`). Backup hanya untuk rollback lokal, jangan dibagikan.
