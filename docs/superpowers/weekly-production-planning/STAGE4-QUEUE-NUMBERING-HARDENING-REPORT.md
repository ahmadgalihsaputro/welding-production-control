# Stage 4 — Queue Numbering Hardening Report

Tanggal: 2026-12-16
Lingkup: penomoran `QueueItem.no`, perbaikan dua DB test, audit reproducibility
migration Stage 4.
Sifat: hanya database test `wpc_test_20261212`; tanpa migration produksi, tanpa
commit, tanpa push.
Gate `STAGE4_PERSIST_ACTIVATED = false` tetap; Save/Overwrite/Approval/Release
tetap disabled.

## 1. Akar masalah

Ada dua jalur pembuatan QueueItem dengan logic nomor berbeda:

| Jalur | Lokasi | Logic lama |
|---|---|---|
| Scan/collect | `backend/src/lib/queue.ts` → `createCollectQueueItem` | advisory lock + `MAX(no) + 1` global |
| Production release | `backend/src/services/productionPlanning.service.ts` | `count(line, targetShift) + 1`, tanpa lock |

Cacat yang terbukti:

1. **Nomor dipakai ulang.** `MAX(no) + 1` dan `count + 1` bergantung pada isi
   tabel. Menghapus baris dengan nomor tertinggi membuat nomor itu diberikan
   lagi ke item baru.
2. **Concurrent release.** Dua transaksi release membaca count yang sama lalu
   menulis nomor yang sama. Tidak ada lock bersama antara scan dan release.
3. **Multi-hari.** Release menghitung per line/shift, bukan per nomor global,
   sehingga hari kedua dapat memakai nomor yang sudah dipakai hari pertama.
4. **Scan vs release.** Scan memakai advisory lock, release tidak. Keduanya
   dapat berjalan bersamaan dan menghasilkan nomor duplikat.

Tidak ada unique constraint pada `QueueItem.no` di database. Constraint yang
ada hanya `QueueItem_pkey(id)` dan `QueueItem_kanbanId_key`.

## 2. Mekanisme baru

Satu sumber nomor: **Postgres sequence `QueueItem_no_seq`**.

- Sequence tidak pernah mundur. Nomor yang sudah keluar tidak dipakai lagi
  meskipun barisnya dihapus.
- `nextval()` atomik. Dua transaksi bersamaan mendapat nomor berbeda tanpa lock
  aplikasi.
- Nomor diambil di dalam transaksi yang sama dengan insert QueueItem.
- Berlaku untuk scan dan release karena keduanya memanggil satu helper.

Helper tunggal (`backend/src/lib/queue.ts`):

```ts
export async function allocateQueueNo(tx: Prisma.TransactionClient): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ nextval: bigint }>>`SELECT nextval('"QueueItem_no_seq"') AS nextval`
  return Number(rows[0].nextval)
}
```

Pemakaian:

- `createCollectQueueItem` (scan/collect/supplier/assy/sub-assy memakai jalur
  scan yang sama) memanggil `allocateQueueNo`.
- `releasePlanToQueue` memanggil `allocateQueueNo` per QueueItem; `count + 1`
  dihapus.

Fallback: bila sequence belum ada (database yang belum menerima migration),
helper kembali ke jalur lama `advisory lock + MAX(no) + 1`. Jalur ini hanya
untuk kompatibilitas sampai migration diterapkan; tidak dipakai di test DB.

## 3. Schema dan migration

Perubahan additive, satu migration baru:

`backend/prisma/migrations/20261216090000_queue_item_no_sequence/migration.sql`

```sql
CREATE SEQUENCE "QueueItem_no_seq";
SELECT setval('"QueueItem_no_seq"', COALESCE((SELECT MAX("no") FROM "QueueItem"), 0) + 1, false);
```

- Database kosong: `nextval()` pertama = 1.
- Database berisi: sequence mulai dari `MAX(no) + 1`, sehingga tidak menabrak
  nomor lama.
- Tidak ada perubahan tabel, kolom, index, atau constraint.
- Migration diterapkan **hanya** ke `wpc_test_20261212` lewat
  `prisma migrate deploy` dengan `DATABASE_URL` proses diarahkan ke test DB.
  `prisma migrate status` mengonfirmasi target `wpc_test_20261212`.
- Database produksi `wpc` tidak di-migrate. Sequence tidak ada di `wpc`.

Unique index pada `no` sengaja **tidak** ditambahkan: fitur reorder dan archive
memadatkan nomor urut (1..N untuk item aktif), sehingga item archived dapat
memiliki nomor yang sama dengan item aktif. Identitas item adalah `id` dan
`kanbanId`. Nomor baru dari sequence tetap unik dan monoton. Menambahkan unique
index akan merusak perilaku archive/reorder yang sudah lulus.

## 4. Regression test

File: `backend/tests/db/queueNumbering.test.ts` — **12/12 lulus**.
File ini sudah ada sebelumnya (4 source-guard test untuk advisory lock dan
reorder). Test lama dipertahankan, satu di antaranya disesuaikan ke kontrak baru
(pembuatan nomor lewat satu allocator), dan test baru ditambahkan.

| # | Skenario | Bukti |
|---|---|---|
| S1 | Pembuatan nomor lewat satu allocator | `createCollectQueueItem` dan `releasePlanToQueue` sama-sama memakai `allocateQueueNo`; release tidak lagi memakai `queueItem.count` |
| S2 | Nomor berasal dari sequence | body `allocateQueueNo` memanggil `nextval` pada `QueueItem_no_seq`, tanpa `count(` |
| S3 | Migration additive | `CREATE SEQUENCE "QueueItem_no_seq"` + `setval`, tanpa `DROP` |
| S4–S6 | Reorder (temporary range, duplikat id, route dua fase) | tidak berubah dari file lama |
| D0 | Allocator monoton | dua pemanggilan berurutan: kedua > pertama |
| 1 | Baris dengan nomor tertinggi dihapus, item baru tetap lebih besar | nomor baru > nomor yang dihapus |
| 2 | 10 pembuatan paralel | 10 nomor berbeda |
| 3 | Scan dan release bersamaan | 3 item (1 scan + 2 release) semua nomor berbeda |
| 4 | Release multi-hari (3 hari × 2 kanban) | 6 item, 6 nomor berbeda, 6 kanban berbeda |
| 5 | Retry idempoten `releaseKey` sama | 0 item baru, count/max tidak berubah, nomor berikutnya = max + 1 (sequence tidak terpakai) |

Test memakai jalur nyata: `createCollectQueueItem` untuk scan dan
`releasePlanToQueue` untuk release, bukan helper tiruan.

## 5. Dua DB test yang gagal

File: `backend/tests/db/verifyCycleTimes.test.ts`.

Akar masalah:

- Test memakai `prisma.partMaster`, model yang tidak ada. Schema hanya punya
  `ProductionPart`; `partMaster` adalah nama lama.
- Test juga membaca data produksi (5 part Assy) tanpa fixture. Di test DB
  kosong, data itu tidak ada, jadi test tidak mungkin lulus sebagai DB test.

Maksud test tetap dipertahankan: memverifikasi lima cycle time Stage 4 dan
memastikan tidak ada part lain yang ikut berubah.

Perbaikan:

- Model diganti ke `ProductionPart`.
- Test membuat fixture sendiri: 5 part dengan cycle time 57/62/68/74/81 detik,
  plus 1 control part dengan `cycleTime = null`.
- `before`/`after` membuat dan menghapus fixture, termasuk `StockItem` karena
  `ProductionPart.partNumber` memiliki FK ke `StockItem`.
- Assertion 1: kelima nilai cycle time cocok.
- Assertion 2: hanya kelima part itu yang punya cycle time; control tetap null
  dan semua nilai positif. Pengecekan dibatasi ke fixture karena test DB dipakai
  bersama suite lain.

Hasil: **2/2 lulus**. Test tidak dihapus dan tidak sekadar diganti nama model.

## 6. Audit reproducibility migration

### 6.1 Kondisi aktual

| Database | Migration tercatat | Struktur |
|---|---|---|
| `wpc_test_20261212` | 30/30 applied | cocok dengan schema repo (diff kosong) |
| `wpc` (produksi) | 27 applied, berhenti di `20261211042903_add_weekly_production_plan` | Stage 4 belum diterapkan (sesuai keputusan) |

`prisma migrate diff --from-url wpc_test_20261212 --to-schema-datamodel`
menghasilkan "empty migration" setelah reconciliation migration.

### 6.2 Gap yang ditemukan dan diperbaiki

| Gap | Detail | Tindakan |
|---|---|---|
| Kolom approval tidak ada di migration | `approvedById`, `approvedByName`, `approvedAt`, `approvalReason`, `approvedOverload` hanya ditambahkan lewat `prisma db execute` pada test DB | Migration `20261216150000_stage4_reconciliation` menambahkannya dengan `IF NOT EXISTS` |
| Index `approvedById` tidak ada di migration | Hanya ada di test DB | Migration reconciliation menambahkannya dengan `IF NOT EXISTS` |
| Nullability `backlogPcs` berbeda | Migration `20261212000000` membuat `INTEGER NOT NULL DEFAULT 0`; schema `Int?`; test DB di-`DROP NOT NULL` manual | Migration reconciliation `ALTER COLUMN ... DROP NOT NULL` |
| Sequence (baru) | Ditambahkan di migration `20261216090000_queue_item_no_sequence` | Sudah tercatat untuk DB baru |

Semua gap tertutup untuk test DB. Database kosong yang dibangun dari migration
repo kini akan menghasilkan schema Stage 4 yang lengkap (termasuk approval
fields, index, backlogPcs nullable, sequence).

### 6.3 Konsistensi history

- Test DB: 30 migration applied berurutan; file repo juga 30. Konsisten.
- Produksi: 27 applied; tiga migration Stage 4 belum diterapkan. Ini disengaja,
  bukan drift.
- Tidak ada migration history yang diubah manual. Migration baru diterapkan
  lewat `prisma migrate deploy`, bukan `db execute`.

## 7. Hasil test lengkap

| Suite | Hasil |
|---|---|
| Queue numbering regression | 12/12 lulus |
| Verify cycle times | 2/2 lulus |
| Approval & Release HTTP | 21/21 lulus |
| Persistence HTTP | 10/10 lulus |
| Persistence service | 5/5 lulus |
| Backend unit | 280/280 lulus |
| Full DB suite (`--test-concurrency=1`) | **258/258 lulus**, 0 fail |
| Backend typecheck | lulus |
| Frontend tests | 268/268 lulus |
| Frontend typecheck | lulus |
| Frontend build | lulus |

Test body benar-benar berjalan: tidak ada kegagalan `before` hook. Suite HTTP
membuat plan, menghitung, approve, dan release lewat route asli.

## 8. Audit database setelah test

| Pemeriksaan | Hasil |
|---|---|
| `QueueItem` di test DB | 0 baris |
| Baris fixture `QNO-%` / `CYCLE-VERIFY-%` | 0 di `ProductionPart`, `StockItem`, weekly plan |
| Sequence `QueueItem_no_seq` | ada, `last_value = 785`, `is_called = true` (naik selama test, tidak di-reset) |
| Migration test DB | 29/29, termasuk sequence |
| `wpc` | tidak disentuh; 5 QueueItem, max `no = 5` (pembacaan read-only) |

Sequence yang tetap maju setelah cleanup adalah perilaku yang diinginkan: nomor
tidak boleh dipakai ulang.

## 9. Risiko tersisa

1. **Restore database.** Jika `wpc` dipulihkan dari backup setelah sequence
   dibuat, sequence harus di-`setval` ke `MAX(no)` lagi. Tanpa itu nomor bisa
   bentrok. Tambahkan langkah ini ke runbook restore.
2. **Reorder/archive.** `no` adalah nomor urut tampilan, bukan identitas permanen.
   Reorder memadatkan nomor item aktif dan dapat memakai kembali nomor item
   archived. Identitas tetap `id`/`kanbanId`. Perubahan ini tidak menyentuh
   perilaku tersebut.
3. **Fallback.** Database yang belum menerima migration sequence masih memakai
   `MAX(no) + 1`, sehingga nomor tertinggi yang dihapus masih dapat dipakai
   ulang. Fallback hilang setelah migration diterapkan.
4. **Gap migration Stage 4** pada §6.2 masih terbuka untuk database baru.

## 10. Perintah reproduksi

```powershell
cd backend
$env:WPC_TEST_DB='1'
$env:WPC_TEST_DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public'
$env:JWT_SECRET='wpc-test-secret'
npx tsx --test --test-concurrency=1 tests/db/queueNumbering.test.ts
npx tsx --test --test-concurrency=1 tests/db/verifyCycleTimes.test.ts
npx tsx --test --test-concurrency=1 --test-timeout=120000 tests/db/*.test.ts
npx tsx --test tests/unit/*.test.ts
npx tsc --noEmit -p tsconfig.json
```
