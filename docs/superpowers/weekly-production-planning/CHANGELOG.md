# Changelog — Weekly Production Planning Assy

Mencatat perubahan source code dan schema. Stage 0 dan Stage 1 tidak mengubah source.

## 2026-12-12 — Test Infrastructure — Isolated Test Server (tanpa perubahan produk)

**Hanya infrastruktur test. Tidak ada perubahan logika bisnis, schema, atau data.**

| File | Jenis | Deskripsi |
|---|---|---|
| `backend/tests/helpers/testDbUrl.ts` | baru | Validator murni URL DB test: tolak kosong, URL invalid, protokol non-postgres, host non-loopback, nama di luar `wpc_test_*`. Tidak membuka koneksi |
| `backend/tests/helpers/testServer.ts` | baru | `startTestServer()`: guard → dynamic import Prisma app → preflight `current_database()` → `app.listen(0, '127.0.0.1')` → `{ baseUrl, close }`; tolak port 4000 |
| `backend/tests/helpers/testDbGuard.ts` | refactor | Memakai `assertSafeTestDatabaseUrl`; perilaku (exit 1 sebelum Prisma, set `DATABASE_URL`, preflight) dipertahankan |
| `backend/tests/helpers/shiftFixtures.ts` | baru | `ensureActiveShifts()` untuk test DB baru tanpa master data |
| `backend/tests/unit/testServerGuard.test.ts` | baru | 9 test penolakan URL tidak aman, tanpa koneksi DB |
| `backend/tests/db/weeklyPlan.test.ts` | perubahan | Hapus URL hardcode `127.0.0.1:4000`; pakai `startTestServer().baseUrl`; token memakai `process.env.JWT_SECRET` dari guard; server ditutup di `after()` |
| `backend/tests/db/collectStoreOut.test.ts`, `scanCollect.test.ts`, `scanPartNumberQueue.test.ts` | perubahan | Panggil `ensureActiveShifts()` (resolver shift butuh `ShiftConfig` aktif) |

Hasil: unit **256/256**, test DB per file **217/217 lulus di 28 file, tanpa
hang**, typecheck + build lulus. `grep 127.0.0.1:4000` di `tests/` = 0.

Verifikasi full suite serial (2026-12-12):
`node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 --test-timeout=120000 tests/db/*.test.ts`
→ **217/217 lulus, 0 fail, 11,5 detik, tanpa hang**. Penyebab hang lama
terkonfirmasi: file test paralel pada satu database. Setelah suite, test DB
hanya menyisakan 2 baris `ShiftConfig` fixture; seluruh tabel lain 0. Produksi
`wpc` tidak berubah (audit read-only identik).

Backup project sebelum perubahan: `C:\Users\HP ENVY\Downloads\BUILD\_backup\wpc-20261212-082254`
(65,5 MB, 3914 file, termasuk `.git` dan `.env`; exclude `node_modules`/`dist`).

## 2026-12-12 — Stage 4 Persistence — SELESAI DI TEST DB + INSIDEN KESELAMATAN

**Status: persistence teruji di test DB `wpc_test_20261212`. Migration produksi
belum diterapkan (menunggu persetujuan). Dua insiden terjadi dan ditangani.**

### Schema dan persistence

| File | Jenis | Deskripsi |
|---|---|---|
| `backend/prisma/schema.prisma` | perubahan | Field Day direname ke per-shift: `s1/s2{Normal,Overtime,NormalSpare,OvertimeSpare,TotalSpare}Minutes` + `overloadMinutes` + `backlogPcs`; Plan + `hasOverload`. Field approval/release = Stage 6, tidak ditambahkan |
| `backend/prisma/migrations/20261212000000_add_stage4_allocation_fields/` | ditulis ulang | 12 ALTER Day + 1 ALTER Plan; diterapkan hanya ke test DB |
| `backend/src/services/productionPlanning.service.ts` | rewrite persist | `persistProductionAllocation`: transaction, anti-duplikat (`DuplicateAllocationError`, option `overwrite`), tulis s1*/s2* + backlogPcs + hasOverload, error jika day row hilang. Helper `resolveCapMinutes`, `buildDayAllocationUpdate` diekspor |
| `backend/src/routes/weeklyPlan.ts` | perubahan | `POST /:id/calculate?persist=1` opt-in; 409 duplicate kecuali `persistOverwrite=1`; `operationalReady` + `persistResult` di response |

### Test

| File | Deskripsi |
|---|---|
| `backend/tests/unit/persistMapping.test.ts` | baru: mapping dual/S1-only/S2-only, backlog, multi-part/multi-date, cap helper |
| `backend/tests/unit/stage4Performance.test.ts` | baru: DP 200 unit/5 tanggal 11,3 ms; backlog DP 200 unit/excess 1750 menit 27,1 ms (bound 10 s) |
| `backend/tests/db/stage4Persist.test.ts` | baru: 5 integration test di test DB — rollback transaksi, persist+baca ulang (pcs & menit konsisten, spare+used=680/570), duplikat ditolak/lolos dengan overwrite, missing cycleTime → MASTER_DATA_MISSING, status non-draft ditolak |

Hasil: unit **247/247**, integration Stage 4 **5/5**, typecheck + build lulus.

### Insiden 1 — migration terlanjur ke DB produksi `wpc`

`prisma migrate deploy` dijalankan hanya dengan `WPC_TEST_DATABASE_URL`;
Prisma tidak membaca variabel itu dan memakai `DATABASE_URL` dari `.env`,
sehingga migration Stage 4 terlanjur diterapkan ke `wpc`. Dampak: DDL murni
pada tabel weekly yang kosong (0 baris), tidak ada data hilang. Remediasi
satu transaksi: DROP 13 kolom + DELETE record `_prisma_migrations` Stage 4.
Audit pasca-remediasi: kolom Stage 4 = 0, migration terakhir = Stage 3,
jumlah baris semua tabel operasional identik dengan baseline, `MAX(createdAt)`
terbaru = 2026-12-11 08:10:13 (tidak ada tulisan baru). Aturan baru:
migration test DB harus override `DATABASE_URL` secara eksplisit.

### Insiden 2 — full `test:db` menggantung

Full suite >35 menit tanpa selesai, dihentikan aman. Output hilang karena
pipe `Select-Object -Last N` mem-buffer. Penyebab dugaan: test lama
`tests/db/weeklyPlan.test.ts` hardcode HTTP `127.0.0.1:4000` = dev server
dengan DB produksi. Audit dua kali: `wpc` tidak berubah. Full test:db
dilarang jalan ulang sampai test server terisolasi dibuat (desain di
[TEST-REPORT.md](./TEST-REPORT.md)).

## 2026-12-12 — Stage 4 Production Planning Engine — ALGORITMA SELESAI, PERSISTENCE BELUM

**Status: Algoritma tervalidasi independen. Persistence dan UI belum dikerjakan.**

Tanpa perubahan database produksi, tanpa persistence, tanpa commit/push.

### Core Algorithm

| File | Jenis | Deskripsi |
|---|---|---|
| `backend/src/lib/kanbanAllocation.ts` | baru | Konversi demand → unit kanban (§8, parsial utuh), subset-sum DP alokasi shift dengan biaya fase + tie-break §12.6, backlog DP knapsack pcs-minimum §12.4, load leveling antarhari §10.2 (hormati deadline, workday, holiday), guard DP (`MAX_DP_UNITS=200`, `MAX_DP_SECONDS=100000`) |
| `backend/src/services/productionPlanning.service.ts` | perubahan besar | Pipeline §10.1a-§12: per tanggal → build kanban units → load leveling → alokasi shift → backlog → spare per shift per part. Kapasitas dari Stage 1 (480/200/680, 420/150/570), bukan DB. `calculateShiftBalance` + `calculateSpares` diekspor. `/calculate` read-only mengembalikan alokasi detail |
| `backend/tests/unit/kanbanAllocation.test.ts` | baru | 24 test: build kanban, alokasi shift normal/overtime/overload/single-shift, backlog DP, guard DP, load leveling, integrasi multi-part, parsial utuh antar shift |
| `backend/tests/unit/productionPlanning.test.ts` | perubahan | 17 test shift balance + spares sesuai Stage 1 |
| `backend/verify-stage4.ts` | baru (read-only) | Skrip verifikasi independen: 57 cek, expected dihitung manual dari Stage 1, bukan dari output fungsi |
| `backend/prisma/schema.prisma` | perubahan | Field Stage 4 di `WeeklyProductionPlanDay` + `WeeklyProductionPlan` (**belum di-migrate**) |
| `backend/prisma/migrations/20261212000000_add_stage4_allocation_fields/migration.sql` | baru | Migration Stage 4 (**belum diterapkan ke DB mana pun**) |

### Bug diperbaiki saat verifikasi

- **Single-shift overload di service**: `excessMinutes` dan `overloadMinutes` memakai
  `totalMinutes − 1250` untuk semua kasus. S1-only 700 menit menghitung excess 0 →
  backlog 0 padahal demand melebihi cap 680. Kini cap shift-spesifik
  (S1-only 680, S2-only 570, dual 1250) dan `allocationStatus` OVERLOAD
  juga dipicu warning OVERLOAD single-shift.

### Verifikasi

- Unit test backend: **237 pass, 0 fail** (termasuk 24 kanban allocation).
- Verifikasi independen `npx tsx verify-stage4.ts`: **57/57 cek lulus**.
- `npm run typecheck` + `npm run build`: lulus.
- Determinisme: dua run input sama → output identik.
- Bukti perhitungan 4 skenario: [STAGE-4-PRODUCTION-PLANNING-ENGINE.md §13](./STAGE-4-PRODUCTION-PLANNING-ENGINE.md).

### Belum dikerjakan (pekerjaan terpisah)

- Migration Stage 4 belum diterapkan; Prisma client belum di-regenerate
  (service memakai type assertion sementara di jalur persist).
- Persist hasil calculate belum diuji end-to-end (butuh test DB terisolasi).
- UI hasil kalkulasi (Stage 5), approval/release (Stage 6).

## 2026-12-11 — Stage 3 Weekly Customer Collect Plan — COMPLETE

**Status: Implementation Complete — All Tests Pass**

Database test: `wpc_test_20261211` (PostgreSQL 18.7, `127.0.0.1:5432`).
Dibuat setelah persetujuan pengguna, dihapus setelah verifikasi. Database `wpc`
tidak dipakai test dan tidak berubah.

### Schema & Migration

| File | Perubahan |
|---|---|
| `backend/prisma/schema.prisma` | Tambah 3 model: `WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay` + relasi ke `User`, `ProductionPart` |
| `backend/prisma/migrations/20261211042903_add_weekly_production_plan/migration.sql` | Migration create table + index + FK (applied to production) |

### Core Library

| File | Jenis | Deskripsi |
|---|---|---|
| `backend/src/lib/weeklyPlan.ts` | baru | Collect dates dari `production-calendar`, distribusi remainder ke tanggal paling awal, validasi master data (`MASTER_DATA_MISSING` bila cycleTime null), schema Zod create/edit/cancel |
| `backend/tests/unit/weeklyPlan.test.ts` | baru | 19 unit test: collect dates, splitEvenly, master data status, validasi schema |

### Backend API Routes

| File | Endpoint | Role | Deskripsi |
|---|---|---|---|
| `backend/src/routes/weeklyPlan.ts` | `GET /api/weekly-plan` | all auth | List plan (draft/confirmed/cancelled) |
| | `GET /api/weekly-plan/:id` | all auth | Detail plan + lines + days |
| | `POST /api/weekly-plan` | admin | Create draft plan dengan lines (partNumber, customerCollectQty) |
| | `PATCH /api/weekly-plan/:id` | admin | Edit draft plan (hanya status draft) |
| | `POST /api/weekly-plan/:id/cancel` | admin | Cancel draft plan (min reason 10 char, hanya draft) |

Validasi create/edit:
- Hanya part Assy (`type === 'Assy'`), status active, unique per plan
- `customerCollectQty > 0`, integer
- `periodStart <= periodEnd`, hari kerja minimal 1
- Duplicate part number ditolak 409

Master data snapshot di line: `model`, `line`, `qtyPerKanban` (dari `packaging` atau `KanbanPartConfig`), `kanbanRequired`, `cycleTimeSeconds`, `masterDataStatus` (`OK`/`MISSING_CYCLE_TIME`), `masterDataIssues` JSON.

### Integration Tests

| File | Test | Hasil |
|---|---|---|
| `backend/tests/db/weeklyPlan.test.ts` | 15 test (list, create, edit, cancel, auth, validasi) | 15 pass, 0 fail |

### Frontend

| File | Jenis | Deskripsi |
|---|---|---|
| `frontend/src/types/index.ts` | ubah | Type `WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay`, `PartMaster`, `CreateWeeklyPlanRequest`, `EditWeeklyPlanRequest`, `CancelWeeklyPlanRequest`, `MasterDataSnapshot`, `WeeklyPlanFilters` |
| `frontend/src/lib/weeklyPlanApi.ts` | baru | API client CRUD + cancel |
| `frontend/src/lib/weeklyPlanLib.ts` | baru | `splitEvenly`, `generateWorkingDays`, `formatDateIndo`, `parseDateOnly` |
| `frontend/src/lib/utils.ts` | ubah | Tambah `formatDateIndo`, `parseDateOnly` |
| `frontend/src/data/navigation.ts` | ubah | Menu Admin "Weekly Production Plan" |
| `frontend/src/pages/production/WeeklyPlanListPage.tsx` | baru | Halaman list dengan filter status, aksi Edit/Cancel |
| `frontend/src/pages/production/WeeklyPlanFormPage.tsx` | baru | Form create/edit, validasi client-side, preview distribusi harian |
| `frontend/src/App.tsx` | ubah | Route `/production/weekly-plan`, `/production/weekly-plan/create`, `/production/weekly-plan/edit/:id` |

### Hasil Verifikasi

| Pemeriksaan | Hasil |
|---|---|
| Backend unit test | 193 pass, 0 fail |
| Backend integration test (weeklyPlan) | 15 pass, 0 fail |
| Frontend typecheck + build | lulus |
| Backend typecheck | lulus |
| `prisma validate` | lulus |
| Audit `wpc` sebelum/sesudah | Schema weekly tables ada, data baseline tidak berubah |
| Database test | `wpc_test_20261211` dihapus, `wpc` tetap ada |

### Catatan Implementasi

- Collect dates dari `AppSetting production-calendar` (workdays `[1..6]`, `holidays`), bukan A-06 offset
- Distribusi: `splitEvenly(total, days)` — remainder ke tanggal paling awal
- Cycle time missing → `masterDataStatus: 'MISSING_CYCLE_TIME'`, `masterDataIssues: { cycleTime: 'missing' }`; draft tetap bisa disimpan
- Hanya Admin create/edit/cancel; operator bisa list
- Production fields (`productionDate`, `targetShift`, `plannedQtyPcs`, `allocationStatus`, `releaseKey`, `releasedAt`) nullable dan unused hingga Stage 4
- Test DB isolation mandatory (`WPC_TEST_DB=1`, `wpc_test_*`, guard terbukti 24/24 file exit 1 tanpa env)

## 2026-12-11 — Stage 2 verification execution

Database test: `wpc_test_20261211_ca4e0e` (PostgreSQL 18.7, `127.0.0.1:5432`).
Dibuat setelah persetujuan pengguna, dihapus setelah verifikasi. Database `wpc`
tidak dipakai test dan tidak berubah.

### Perubahan konfigurasi test (tanpa perubahan schema produksi)

| File | Perubahan |
|---|---|
| `backend/tests/helpers/testDbGuard.ts` (baru) | Wajib `WPC_TEST_DB=1`, wajib nama `wpc_test_*`, host loopback, `SELECT current_database()` harus cocok, exit non-zero bila gagal. Set `DATABASE_URL` test sebelum modul aplikasi di-import. |
| `backend/tests/helpers/printTestDb.ts` (baru) | Preflight: cetak nama database, host, port tanpa credential, lalu jalankan guard. |
| `backend/tests/helpers/stage2Fixtures.ts` (baru) | Fixture `TEST-S2-*` dan user `s2test_*`, cleanup hanya di database test. |
| `backend/tests/helpers/stage2Server.ts` (baru) | `app.listen(0)` + `fetch` untuk HTTP E2E. |
| `backend/tests/unit/*` (25 file) | Dipindah dari `tests/`; import diperbarui. |
| `backend/tests/db/*` (24 file lama + 2 baru) | Dipindah dari `tests/`; fallback `DATABASE_URL ??= '...wpc?schema=public'` dihapus; guard di-import paling awal. |
| `backend/package.json` | `test` = unit saja, `test:db` = suite database, `test:db:preflight` = preflight. |

File test baru: `tests/db/stockAdjustmentConcurrency.test.ts` (7 test),
`tests/db/stockAdjustmentHttp.test.ts` (12 test).

### Insiden selama persiapan

Saat pemindahan file pertama, encoding file test rusak (mojibake) karena PowerShell
menulis ulang dengan encoding non-UTF-8. File dipulihkan dari git, pemindahan diulang
dengan Node (UTF-8). Setelah pemulihan, guard sempat hilang sehingga satu kali
`npm run test:db` berjalan tanpa guard. Perintah dihentikan, guard dipasang ulang,
dan audit read-only `wpc` sebelum/sesudah menunjukkan jumlah baseline sama serta
0 baris baru. Tidak ada test database dijalankan lagi sebelum guard aktif.

### Hasil verifikasi

| Pemeriksaan | Hasil |
|---|---|
| Guard tanpa `WPC_TEST_DB` | 24/24 file menolak, exit 1, tanpa koneksi |
| Guard dengan URL database `wpc` | ditolak sebelum koneksi |
| Preflight | `current_database()` = `wpc_test_20261211_ca4e0e` |
| `prisma migrate deploy` ke database test | 26 migrasi repo, sukses |
| Concurrency A–F | 7 pass, 0 fail |
| HTTP E2E | 12 pass, 0 fail |
| Backend unit | 174 pass, 0 fail |
| Frontend test | 198 pass, 0 fail |
| Typecheck/build backend + frontend, `prisma validate` | lulus |
| Audit `wpc` sebelum/sesudah | jumlah baseline sama, 0 baris baru, 0 `TEST-*` |
| Database test | dihapus, `wpc` tetap ada |

### Gap idempotency yang terkonfirmasi

Skenario D membuktikan dua request dengan key sama untuk dua Part Number berbeda
sama-sama sukses (double apply). Penyebab: dedup memakai teks `AuditLog` tanpa
unique constraint global, dan row lock hanya menyerialkan part yang sama.

Keputusan yang dibutuhkan: tabel/kolom idempotency dengan unique constraint
(rancangan di `STAGE-2-FINAL-VERIFICATION-PLAN.md`). Tanpa itu, jaminan idempotency
hanya per Part Number. Tidak ada migration yang dibuat.

## 2026-12-11 — Stage 2 verification plan

Tidak ada perubahan source code, schema, migration, atau data. Hanya dokumen.

Temuan audit konfigurasi testing:

- Backend `npm test` menjalankan `tests/*.test.ts`, termasuk test yang menulis
  database.
- `PrismaClient` adalah singleton di `backend/src/lib/prisma.ts`; tidak ada
  dependency injection.
- `backend/src/app.ts` mengekspor Express app tanpa listen; HTTP test mungkin,
  tetapi tetap memakai Prisma singleton.
- Tidak ada `.env.test`, guard database, atau pembeda suite unit/DB.
- 11 file test menulis `DATABASE_URL ??= '...wpc?schema=public'`, default ke
  database operasional.
- Test frontend tidak memakai browser; Playwright tidak terpasang.

Dokumen baru `STAGE-2-FINAL-VERIFICATION-PLAN.md` berisi: arsitektur test,
guard database test, skenario concurrency A–F, HTTP E2E 1–10, dua alternatif
idempotency, perintah aman, bukti kelulusan, dan daftar persetujuan.

Tidak ada test database yang dijalankan. Status Stage 2 tetap
**Implementation Complete — Verification Pending**.

## 2026-12-11 — Stage 2 revisi keamanan

Source code berubah. Schema, migration, dan data operasional tidak berubah.

### Audit database read-only

Query hanya `SELECT`/`count`. Tidak ada cleanup, seed, migration, reset, truncate,
atau perubahan `DATABASE_URL`.

| Tabel | Baseline | Sekarang | Selisih |
|---|---|---|---|
| `ProductionPart` | 31 | 31 | 0 |
| `StockItem` | 31 | 31 | 0 |
| `KanbanPartConfig` | 26 | 26 | 0 |
| `BomComponent` | 55 | 55 | 0 |
| `Routing` | 5 | 5 | 0 |
| `QueueItem` | 3 | 3 | 0 |
| `LedgerEntry` | 4 | 4 | 0 |
| `MaterialRequest` | — | 5 | semua seed 2026-12-07, tanpa `TEST-*` |
| `AuditLog` | — | 7 | terakhir 2026-12-10 06:59, tanpa `TEST-*` |

- Record `TEST-*`: 0 di `ProductionPart`, `StockItem`, `LedgerEntry`, `MaterialRequest`, `AuditLog`.
- Baris baru sejak 2026-12-11 00:00 UTC: 0 di `LedgerEntry`, `AuditLog`, `QueueItem`,
  `MaterialRequest`, `CollectPlan`, `ProductionRequest`, `BufferItem`, `CompletedBox`,
  `KanbanScanEvent`.
- `StockItem.store`: tidak ada perubahan. `5220BA42` = 117, konsisten dengan 4 ledger
  lama (2026-12-10). Semua `updatedAt` lain 2026-12-07.
- Tidak ada user/device/app setting bernama `test`.

Kesimpulan: tidak ada bukti perubahan data persisten dari test. Ini tidak membuktikan
tidak pernah ada tulis sementara (rollback/cleanup), hanya tidak ada sisa data.

### Perbaikan frontend — `StockBaselinePage.tsx`

| Masalah | Perbaikan |
|---|---|
| Input kosong jadi 0 | Input disimpan sebagai string mentah; `parsePhysicalCount` menolak kosong, pecahan, negatif, teks. Nol hanya valid bila diketik eksplisit. |
| Validasi | Baris invalid ditandai `aria-invalid`, badge, callout, dan memblokir simpan. |
| Pending changes hilang karena filter | `pendingRows` dihitung dari seluruh `rowsWithCalc`; filter hanya memengaruhi tabel. Footer menampilkan jumlah pending di luar filter. |
| Key dipakai ulang seumur halaman | Key dibuat per operasi lewat `crypto.randomUUID()` (fallback tanpa dependency), disimpan per part selama operasi belum selesai, dan dihapus setelah sukses. Retry memakai key yang sama. Edit nilai = logical save baru, key lama dibuang. Item yang sudah tersimpan ditandai agar tidak terkirim ulang saat retry. |
| 409 buta dianggap sukses | Hanya `DUPLICATE_SAME_OPERATION` yang dianggap sukses. `IDEMPOTENCY_CONFLICT` ditampilkan sebagai konflik dan key dibuang. |

File baru: `frontend/src/lib/stockBaseline.ts` (parser murni),
`frontend/tests/stockBaselineSafety.test.ts` (8 test).

### Perbaikan backend — bukti idempotency

- `backend/src/lib/stock.ts`: tambah `adjustmentSignature` dan
  `isSameAdjustmentOperation`.
- `backend/src/routes/inventory.ts`: audit menyimpan `sig:store-<target>` atau
  `sig:qty-<delta>` di samping `idem:<key>`. Duplikat hanya dianggap operasi sama
  bila part dan signature cocok. Bila tidak, respons 409
  `IDEMPOTENCY_CONFLICT`. Bila cocok, 409 `DUPLICATE_SAME_OPERATION`.
- Row lock `SELECT ... FOR UPDATE` dan pengecekan tetap di dalam transaksi.
- `backend/tests/stockAdjustment.test.ts`: tambah 4 test bukti idempotency.

### Batas pengujian

- Full backend `npm test` **tidak dijalankan** karena menjalankan 18 file yang
  menyentuh database `public`.
- Test backend yang dijalankan hanya `npx tsx --test tests/stockAdjustment.test.ts`
  (tidak membuka koneksi database).
- Test konkurensi database nyata belum dilakukan. Tidak ada database uji terisolasi
  yang terverifikasi, jadi race condition database belum dibuktikan secara empiris.

### Keterbatasan idempotency yang tersisa

- Dedup memakai teks `AuditLog`, bukan unique constraint. Untuk Part Number yang
  sama, `SELECT ... FOR UPDATE` menyerialkan request sehingga aman. Dua request
  dengan key sama untuk part berbeda yang masuk bersamaan masih bisa lolos
  dua-duanya karena tidak ada indeks unik. Ini kesalahan pemakaian key oleh client,
  bukan alur normal.
- Rancangan bila ingin jaminan penuh: tabel/kolom `IdempotencyRecord(key unique,
  partNumber, signature, ledgerEntryId, createdAt)` di dalam transaksi yang sama.
  Butuh migration dan persetujuan pengguna; belum dibuat.

## 2026-12-11 — Stage 2

Source code berubah. Schema, migration, dan data tidak berubah.

| File | Jenis | Alasan | Dampak |
|---|---|---|---|
| `backend/src/routes/inventory.ts` | ubah | Endpoint `POST /api/inventory/adjustment` harus admin saja (Q-06); tambah idempotency key, guard hasil negatif, dan respons 404/409/400 yang eksplisit | Leader dan operator ditolak 403; request duplikat 409 tanpa ledger ganda; delta 0 tidak menulis transaksi |
| `backend/tests/stockAdjustment.test.ts` | baru | Unit test `applyStockMovement`, status stok, dan aturan guard | 13 test lulus; tidak menulis database |
| `frontend/src/lib/inventoryApi.ts` | ubah | Teruskan `idempotencyKey` ke endpoint adjustment | Halaman baseline bisa idempotent |
| `frontend/src/pages/inventory/StockBaselinePage.tsx` | baru | Halaman input hitung fisik, adjustment otomatis, simpan per item | Admin bisa mencatat baseline; non-admin melihat akses ditolak |
| `frontend/src/App.tsx` | ubah | Daftarkan route `/inventory/baseline` | Halaman dapat dibuka |
| `frontend/src/data/navigation.ts` | ubah | Menu `Stock Baseline` khusus Admin + label terjemahan | Menu tersembunyi dari leader/operator |

Rincian perilaku endpoint adjustment:

- `requireRole('admin')` di backend. Frontend juga memblokir non-admin, tetapi
  penolakan utama tetap di backend.
- Rumus: `delta = newStore − store_saat_ini` (atau `qty` bila dikirim);
  `newStore` adalah hasil hitung fisik. `delta = 0` → 400 tanpa ledger.
- `store + delta < 0` → 400. `newStore` negatif sudah ditolak skema Zod.
- Semua perubahan tetap melalui `applyStockMovement` → `LedgerEntry`
  (`type: 'Adjustment'`) di dalam transaksi yang sama dengan `AuditLog`.
- Idempotency: `idempotencyKey` opsional. Pengecekan dilakukan di dalam
  transaksi setelah `SELECT ... FOR UPDATE`, sehingga dua request bersamaan
  dengan key sama tidak lolos dua-duanya. Key disimpan di detail audit:
  `idem:<key>`. Duplikat → 409, ledger tidak bertambah.
- Audit mencatat part, delta, alasan, dan (bila ada) idempotency key.
  Aktor tercatat di `LedgerEntry.user`; `AuditLog` tidak punya kolom user.

Tidak dikerjakan pada Stage 2:

- Tidak ada perubahan `StockItem.buffer`, `safetyStock`, atau `maxStore` (A-02).
- Tidak ada perhitungan buffer 4 jam.
- Tidak ada perubahan workflow Collect scan (A-12).
- Tidak ada migration atau kolom idempotency khusus. Dedup memakai detail
  `AuditLog`; kolom/tabel khusus butuh persetujuan schema.

## 2026-12-10 — Stage 1 revisi 3

- Tidak ada perubahan source code.
- Tidak ada perubahan schema atau migration.
- Tidak ada perubahan data.
- `STAGE-1-BUSINESS-RULES.md` diperbarui (Revisi 3):
  - Contoh 4 diverifikasi total 1.005 pcs/menit/101 kanban, backlog 0 terbukti.
  - Contoh 6 dikoreksi: `M = 1.300` → alokasi 1.250, backlog 50 menit = 1 kanban G + 1 kanban F = 30 pcs. Overload 0 hanya setelah backlog dikurangi.
  - `M` didefinisikan eksplisit sebagai beban per tanggal produksi (bagian 10.1a).
  - Overload memilih backlog dengan pcs minimum via DP/knapsack, bukan rasio.
  - Tie-break tunggal ditetapkan dan dipakai di Contoh 4 (pilih 135/70 dari 4 kandidat).
  - Usulan Proposed A-06: "satu hari kerja sebelumnya" (9.3a) menghasilkan 11–17 Desember.
  - Usulan Proposed A-12: `Unplanned Collect` tanpa QueueItem, Store Out sekali (14.7a).
  - Rekonsiliasi revisi memetakan status queue ke tindakan (14.3).
  - `REVIEW FINDINGS` R-14 sampai R-20 ditambahkan.
  - Tujuh contoh perhitungan (Contoh 7 load leveling ditambahkan).
  - Status: **Ready for Approval**.
- `DECISIONS.md`: asumsi A-02, A-06, A-12 status **Blocker/Proposed** dengan jujur.
- `README.md`, `PROGRESS.md`, `TEST-REPORT.md`, `NEXT-STEP.md` diperbarui.

Temuan yang dicatat, bukan diubah:

- Sheet `Komposisi` tidak punya kolom cycle time; `seed.ts` membaca kolom spacer
  kosong. Penyebab 0 dari 5 part Assy memiliki cycle time.
- Sel Excel `Jam Kerja` G4 berisi 0,147916666666667 (213 menit bila × 1440).
  Keputusan resmi tetap 200 menit; sumber dan seed harus diselaraskan.
- `StockItem.buffer` selalu 0 di seed; `safetyStock` = 15% maxStore, bukan buffer
  4 jam; `InventoryLocation` hanya punya `capacity`.
- Route `PATCH /api/master/shifts/:id` belum menulis `AuditLog`.
- `POST /api/inventory/adjustment` masih mengizinkan leader.

## 2026-12-10 — Stage 1 revisi

- Tidak ada perubahan source code.
- Tidak ada perubahan schema atau migration.
- Tidak ada perubahan data.
- `STAGE-1-BUSINESS-RULES.md` ditulis ulang (Revisi 2):
  - pembagian shift diganti dari proporsi 480:420 / 200:150 menjadi
    keseimbangan sisa waktu: `(M+60)/2` dan `(M−60)/2`, overtime
    `(R+50)/2` dan `(R−50)/2`;
  - `spareMinutes` dipecah menjadi `normalSpareMinutes`,
    `overtimeUsedMinutes`, `overtimeSpareMinutes`, `totalSpareMinutes`;
  - algoritma diskrit kanban utuh (subset-sum) ditambahkan;
  - load leveling antarhari dan backlog eksplisit ditambahkan;
  - enam contoh perhitungan dihitung ulang;
  - stock buffer 4 jam ditandai blocker A-02 dengan bukti source code;
  - aturan tanggal produksi ditandai blocker A-06;
  - feature flag Stage 6–7 dan rekonsiliasi queue revisi ditambahkan;
  - relasi Prisma plan-line-day dibuat hierarkis dan konsisten;
  - bagian `REVIEW FINDINGS` dengan R-01 sampai R-13 ditambahkan.
- `DECISIONS.md`: Q-03a prinsip keseimbangan sisa waktu, D-09 sampai D-13,
  tabel asumsi A-01 sampai A-12 dengan status jujur.
- `README.md`, `PROGRESS.md`, `CHANGELOG.md`, `TEST-REPORT.md`, `NEXT-STEP.md`
  diperbarui.

Temuan yang dicatat, bukan diubah:

- Sheet `Komposisi` tidak punya kolom cycle time; `seed.ts` membaca kolom spacer
  kosong. Penyebab 0 dari 5 part Assy memiliki cycle time.
- Sel Excel `Jam Kerja` G4 berisi 0,147916666666667 (213 menit bila × 1440).
  Keputusan resmi tetap 200 menit; sumber dan seed harus diselaraskan.
- `StockItem.buffer` selalu 0 di seed; `safetyStock` = 15% maxStore, bukan buffer
  4 jam; `InventoryLocation` hanya punya `capacity`.
- Route `PATCH /api/master/shifts/:id` belum menulis `AuditLog`.
- `POST /api/inventory/adjustment` masih mengizinkan leader.

## 2026-12-10 — Stage 1

- Tidak ada perubahan source code.
- Tidak ada perubahan schema atau migration.
- Tidak ada perubahan data.
- `DECISIONS.md` diperbarui: Q-01 sampai Q-07 berstatus Accepted.
- Dokumen baru `STAGE-1-BUSINESS-RULES.md`: business rules, model kapasitas,
  algoritma harian dan shift, aturan kanban, status dan revisi, rancangan tabel,
  hubungan CollectPlan/QueueItem/ledger, enam contoh perhitungan, rencana test.
- `README.md`, `PROGRESS.md`, `TEST-REPORT.md`, `NEXT-STEP.md` diperbarui.

Temuan yang dicatat, bukan diubah:

- Sheet `Komposisi` tidak punya kolom cycle time; `seed.ts` membaca kolom spacer
  kosong. Penyebab 0 dari 5 part Assy memiliki cycle time.
- Sel Excel `Jam Kerja` G4 berisi 0,147916666666667 (213 menit bila × 1440).
  Keputusan resmi tetap 200 menit; sumber dan seed harus diselaraskan.
- Route `PATCH /api/master/shifts/:id` belum menulis `AuditLog`.
- `POST /api/inventory/adjustment` masih mengizinkan leader.

## 2026-12-10 — Stage 0

- Tidak ada perubahan source code.
- Tidak ada perubahan schema atau migration.
- Tidak ada perubahan data.
- Dokumen baru di `docs/superpowers/weekly-production-planning/`:
  `README.md`, `STAGE-0-BASELINE.md`, `PROGRESS.md`, `CHANGELOG.md`,
  `DECISIONS.md`, `TEST-REPORT.md`, `ROLLBACK.md`, `NEXT-STEP.md`.
