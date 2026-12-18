# Stage 4 — Verifikasi Approval & Release (bug fix + 21 test HTTP)

Tanggal: 2026-12-16
Lingkup: perbaikan backend Approval & Release Stage 4 dan 21 test HTTP.
Sifat: verifikasi di database test `wpc_test_20261212`; tanpa migration produksi,
tanpa commit, tanpa push.
Status Stage 4 tetap **NO-GO operasional**. Gate `STAGE4_PERSIST_ACTIVATED = false`
tidak diubah.

## 1. Environment uji

| Item | Nilai |
|---|---|
| `WPC_TEST_DB` | `1` |
| `WPC_TEST_DATABASE_URL` | `postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public` |
| Host | loopback `localhost:5432` |
| Preflight guard | lulus, `current_database()` = `wpc_test_20261212` |
| Mode | serial: `--test-concurrency=1` |
| Database produksi `wpc` | tidak disentuh |
| `.env` / `DATABASE_URL` produksi | tidak diubah |

`prisma generate` dijalankan ulang agar Prisma Client lokal memuat kolom Stage 4.
CLI Prisma mencetak "Environment variables loaded from .env" secara otomatis;
nilainya tidak dipakai untuk koneksi test dan tidak ditampilkan.

## 2. Sinkronisasi schema database test

Test DB sebelumnya belum memuat lima kolom approval. `prisma migrate diff`
menunjukkan selisih berikut, lalu diterapkan **hanya** ke `wpc_test_20261212`
lewat `prisma db execute --url`:

```sql
ALTER TABLE "WeeklyProductionPlan" ADD COLUMN IF NOT EXISTS "approvalReason" TEXT,
ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "approvedById" TEXT,
ADD COLUMN IF NOT EXISTS "approvedByName" TEXT,
ADD COLUMN IF NOT EXISTS "approvedOverload" BOOLEAN;
ALTER TABLE "WeeklyProductionPlanDay" ALTER COLUMN "backlogPcs" DROP NOT NULL;
CREATE INDEX IF NOT EXISTS "WeeklyProductionPlan_approvedById_idx" ON "WeeklyProductionPlan"("approvedById");
```

Setelah itu `prisma migrate diff` test DB vs schema repo = "empty migration".
Tidak ada migration baru di repo, tidak ada perubahan schema, tidak ada
perubahan pada `wpc`.

## 3. Bug backend yang diperbaiki

| Kode | Gejala | Akar masalah | Perbaikan |
|---|---|---|---|
| A | Approve 400 `TypeError: Cannot read properties of undefined (reading 'cycleTime')` | query approve tidak meng-include relasi `part`, padahal service membaca `part.cycleTime` | `include: { part: true }` pada query approve |
| B | Release `PrismaClientValidationError` select `type/packaging/cycleTime` pada `WeeklyProductionPlanLine` | field part dibaca dari line, bukan dari `ProductionPart` | select `line.part.{type,process,packaging,cycleTime}` + `line.model` |
| C | Release multi-hari gagal `WeeklyProductionPlanDay_releaseKey_key` | satu `releaseKey` dipakai untuk banyak hari, sedangkan index `releaseKey` unik global | `releaseKey` per hari = `${releaseBatch}:${day.id}` |
| D | Approve tidak pernah memblokir shift ambigu/incomplete | `hasConfigWarnings` hanya cek `SHIFT_CONFIG_MISMATCH` | blocker ikut `SHIFT_CONFIG_AMBIGUOUS` dan `SHIFT_CONFIG_INCOMPLETE`; alias nama `S1`/`Shift 1`, `S2`/`Shift 2` |

Perubahan perilaku release:

- Row lock `SELECT ... FOR UPDATE` pada `WeeklyProductionPlan` di dalam transaksi,
  sehingga dua request bersamaan tidak sama-sama membaca `releaseKey = null`.
- `releaseKey` replays bersifat idempoten: `createdQueueItems = 0`, tanpa
  QueueItem baru.
- Key berbeda setelah plan dirilis → error "already released", HTTP 409 (A-09).
- `releaseKey?` adalah kontrak baru; `queuePrefix?` tetap diterima sebagai alias.
- Release quantity = `plannedQtyPcs`; backlog tidak masuk QueueItem.
- `type`, `process`, `model`, `packaging` diambil dari Master Data
  (`ProductionPart`), bukan dari line.

Tidak ada unique constraint yang dihapus, tidak ada tabel baru.

## 4. Hasil test

### 4.1 Suite HTTP Approval & Release (21 skenario)

`backend/tests/db/stage4ApprovalReleaseHttp.test.ts` — **21/21 lulus**.

| # | Skenario | Hasil |
|---|---|---|
| 1 | Approve overload + reason valid; audit log | lulus |
| 2 | Reason < 10 karakter ditolak | lulus (422 dari Zod; lihat 4.2) |
| 3 | Approve normal tanpa reason | lulus |
| 4 | Non-Admin approve → 403 | lulus |
| 5 | Approve plan non-draft → 400 | lulus |
| 6 | Approve diblokir `CYCLE_TIME_MISSING` | lulus |
| 7 | Release membuat QueueItem sebesar `plannedQtyPcs`; `releaseKey` unik per hari | lulus |
| 8 | Backlog tidak masuk queue; `planned + backlog = demand` | lulus |
| 9 | QueueType/process sesuai Master Data | lulus |
| 10 | Part number, tanggal, shift tidak tercampur | lulus |
| 11 | Replay `releaseKey` sama → `createdQueueItems = 0` | lulus |
| 12 | Dua release bersamaan, key sama → satu rilis | lulus |
| 13 | Dua release bersamaan, key berbeda → 200 + 409 (A-09) | lulus |
| 14 | Non-Admin release → 403 | lulus |
| 15 | Release plan belum approved → 403 | lulus |
| 16 | Release tidak mengubah StockItem/LedgerEntry | lulus |
| 17 | Approve diblokir `SHIFT_CONFIG_MISMATCH` | lulus |
| 18 | Approve diblokir `CALENDAR_SOURCE` default | lulus |
| 19 | Hari overload tanpa `approvedOverload` → `blocked-overload` | lulus |
| 20 | Audit log approval berisi detail benar | lulus |
| 21 | Audit log release berisi detail benar | lulus |

Fixture memakai baris ShiftConfig nyata `Shift 1`/`Shift 2` (bukan membuat `S1`/`S2`
agar tidak ambigu): S1 `8 jam`, overtime `200`; S2 `7 jam`, overtime `150`.
Part overload `${PREFIX}OVH` cycle time `300 s`, qty `1200` (600 pcs/hari → 3000
menit/hari > 1250 menit/hari). Cleanup memakai id yang dicatat saat run, jadi
tidak bergantung pada format `planNumber` dan tidak ada cleanup manual.

### 4.2 Dua penyesuaian assertion

1. **Reason < 10 karakter = 422, bukan 400.** Zod memvalidasi body sebelum
   service. Respons: `{"message":"Validasi gagal.","errors":[{"path":"reason",...}]}`.
   Test mengikuti kontrak nyata.
2. **`approvedOverload` ada di `data.plan`, bukan root.** Route approve memetakan
   field itu ke dalam objek `plan`. Test mengikuti bentuk respons nyata.

### 4.3 Suite lain

| Suite | Hasil |
|---|---|
| `stage4ApprovalReleaseHttp.test.ts` | 21/21 lulus |
| `stage4PersistHttp.test.ts` | 10/10 lulus |
| `stage4Persist.test.ts` | 5/5 lulus |
| Backend unit (`tests/unit/*`) | 280/280 lulus |
| Backend typecheck | lulus |
| Frontend unit | 268/268 lulus |
| Frontend typecheck | lulus |
| Frontend build | lulus (warning dynamic import = pre-existing) |
| Full DB suite (`tests/db/*`) | 258/258 lulus (setelah perbaikan queue numbering + `verifyCycleTimes`) |

Dua kegagalan full DB suite sebelumnya berasal dari `tests/db/verifyCycleTimes.test.ts`
yang memakai `prisma.partMaster` (model tidak ada; schema hanya punya
`ProductionPart`) dan membaca data produksi tanpa fixture. Test itu sudah
diperbaiki pada ronde queue numbering: model aktual, fixture 5 part + 1 control,
assertion cycle time tetap utuh. Full DB suite menjadi **258/258 lulus**.
Detail: [STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md](./STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md).

## 5. Invarian yang terverifikasi

| Invarian | Bukti |
|---|---|
| Release quantity = `plannedQtyPcs` | test 7, 8 |
| Backlog tidak masuk QueueItem | test 8, 19 |
| `plannedQtyPcs + backlogPcs = customerCollectQty` | test 8 |
| QueueType/process dari Master Data | test 9 |
| Part/tanggal/shift tidak tercampur | test 10 |
| Replay key sama tidak menggandakan item | test 11, 12 |
| Key berbeda setelah rilis ditolak 409 | test 13 |
| Release tidak menggandakan stock | test 16 |
| Overload tanpa approval tidak dirilis | test 19 |
| Approval/release tercatat di audit log | test 1, 20, 21 |

## 6. Gate dan risiko

Verifikasi terbaru: [hard gate backend](./STAGE4-BACKEND-HARD-GATE-REPORT.md).
Request langsung Admin untuk approval/release, termasuk retry, kini mendapat
`423 STAGE4_OPERATIONS_DISABLED` sebelum transaksi. Preview tetap tersedia dan
RBAC non-Admin tetap `403`. Angka suite di atas adalah baseline terdahulu; suite
DB tidak diulang pada ronde hard gate karena env test tidak tersedia. Dua suite
HTTP positif memakai simulasi persetujuan bisnis khusus proses test setelah
preflight agar skenario transaksi tetap bisa diuji tanpa membuka gate produksi.

- `STAGE4_PERSIST_ACTIVATED = false` tetap. Tombol Simpan/Timpa/Setujui/Rilis
  tetap disabled di UI.
- A-02, A-06, A-08 tetap tidak diubah dan tetap Pending/Proposed.
- Test DB `wpc_test_20261212` dipertahankan; tidak ada create/drop database.
- Penomoran QueueItem sudah diperbaiki pada ronde
  [STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md](./STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md)
  (sequence `QueueItem_no_seq`); `verifyCycleTimes.test.ts` juga sudah diperbaiki
  dan full DB suite kini 258/258 lulus.

## 7. Perintah reproduksi

```powershell
cd backend
$env:WPC_TEST_DB='1'
$env:WPC_TEST_DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public'
$env:JWT_SECRET='wpc-test-secret'
npx tsx --test --test-concurrency=1 tests/db/stage4ApprovalReleaseHttp.test.ts
npx tsx --test --test-concurrency=1 tests/db/stage4PersistHttp.test.ts tests/db/stage4Persist.test.ts
npx tsx --test tests/unit/*.test.ts
npx tsc --noEmit -p tsconfig.json

cd ../frontend
npm test
npx tsc --noEmit
npm run build
```
