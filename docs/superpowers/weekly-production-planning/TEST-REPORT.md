# Test Report — Weekly Production Planning Assy

## Insiden Migration & Audit Keselamatan — 2026-12-12

### Insiden: migration Stage 4 terlanjur ke DB produksi

`prisma migrate deploy` dijalankan dengan `WPC_TEST_DATABASE_URL` saja. Prisma
tidak membaca variabel itu — perintah memakai `DATABASE_URL` dari `.env`
(`wpc`), sehingga migration `20261212000000_add_stage4_allocation_fields`
terlanjur diterapkan ke DB produksi **`wpc`**.

Dampak: DDL murni, tabel weekly kosong (0 baris), tidak ada data hilang.

Operasi yang terlanjur diterapkan:

1. `WeeklyProductionPlanDay`: ADD COLUMN `s1NormalMinutes`, `s1OvertimeMinutes`,
   `s1NormalSpareMinutes`, `s1OvertimeSpareMinutes`, `s1TotalSpareMinutes`,
   `s2NormalMinutes`, `s2OvertimeMinutes`, `s2NormalSpareMinutes`,
   `s2OvertimeSpareMinutes`, `s2TotalSpareMinutes`, `overloadMinutes`,
   `backlogPcs`.
2. `WeeklyProductionPlan`: ADD COLUMN `hasOverload`.
3. INSERT 1 baris `_prisma_migrations`.

Inverse yang dilakukan (satu transaksi, terverifikasi): DROP COLUMN ke-12+1
kolom, DELETE record `_prisma_migrations` Stage 4. Tidak ada DML pada tabel
operasional. Aturan baru (ROLLBACK.md §Larangan): migration database test
harus override `DATABASE_URL` secara eksplisit, bukan `WPC_TEST_DATABASE_URL`.

### Insiden: full `npm run test:db` menggantung, dihentikan

Full suite berjalan >35 menit tanpa selesai, dihentikan aman (kill tree PID
6624). Output hilang karena pipe `Select-Object -Last N` mem-buffer sampai
selesai. Database test `wpc_test_20261212` dipertahankan untuk investigasi.

### Risiko: test HTTP ke development server

| Test | Jalur | Status |
|---|---|---|
| `tests/db/weeklyPlan.test.ts` | **HTTP `127.0.0.1:4000` (hardcode)** = dev server dengan DB produksi `wpc`. Guard hanya melindungi Prisma di proses test, bukan server terpisah. | **BERBAHAYA** — jangan dijalankan sampai diubah |
| `tests/db/collectPlanRoute.test.ts` | `app.listen(0)` in-process, Prisma satu proses dengan guard | aman |
| `tests/db/stockAdjustment*.test.ts` | `startStage2Server` = `app.listen(0)` in-process | aman |
| 24 test DB lainnya | Prisma langsung, satu proses dengan guard | aman |

### Implementasi test server terisolasi (2026-12-12) — SELESAI

Prinsip: server test berjalan **in-process** dengan guard, memakai Prisma yang
sama dengan aplikasi, dan port ephemeral. Tidak ada fallback ke dev server.

| File | Perubahan |
|---|---|
| `backend/tests/helpers/testDbUrl.ts` | **baru** — validator murni URL test: tolak kosong, URL invalid, protokol non-postgres, host non-loopback, nama di luar `wpc_test_*`. Tidak membuka koneksi |
| `backend/tests/helpers/testDbGuard.ts` | refactor memakai validator; tetap exit 1 sebelum PrismaClient dibuat; set `DATABASE_URL`/`JWT_SECRET`; preflight `current_database()` |
| `backend/tests/helpers/testServer.ts` | **baru** — static import guard, dynamic import `src/lib/prisma.js`, preflight `current_database()` lewat Prisma milik aplikasi, dynamic import `src/app.js`, `app.listen(0, '127.0.0.1')`, tolak port 4000, cleanup `closeAllConnections()` + `server.close()` + `prisma.$disconnect()` |
| `backend/tests/helpers/shiftFixtures.ts` | **baru** — `ensureActiveShifts()` membuat Shift 1/Shift 2 aktif untuk test DB baru tanpa seed |
| `backend/tests/db/weeklyPlan.test.ts` | semua URL 4000 dihapus; `startTestServer()` + `baseUrl`; token ditandatangani dengan `process.env.JWT_SECRET` yang diset guard; server ditutup di `after()` |
| `backend/tests/db/collectStoreOut.test.ts`, `scanCollect.test.ts`, `scanPartNumberQueue.test.ts` | memanggil `ensureActiveShifts()` karena resolver shift butuh baris `ShiftConfig` aktif |
| `backend/tests/unit/testServerGuard.test.ts` | **baru** — 9 test penolakan URL tidak aman (tanpa koneksi DB) |

Urutan evaluasi modul: `testDbGuard` (static import, termasuk top-level await
preflight) → `DATABASE_URL` di-set → baru `src/lib/prisma.js` dan `src/app.js`
di-import dinamis oleh `startTestServer()`. Dengan begitu `PrismaClient`
singleton aplikasi tidak mungkin dibuat dengan koneksi produksi. Preflight
diulang lewat client aplikasi itu sendiri sebelum `listen`.

### Audit isolasi (statis)

- `grep "127.0.0.1:4000|localhost:4000"` di `backend/tests/` = **0 hasil**.
- Semua 28 file `tests/db/*.test.ts` meng-import `testDbGuard.js` sebagai
  import pertama.
- Test HTTP memakai `startTestServer()` (weeklyPlan) atau `app.listen(0)`
  in-process (collectPlanRoute, stockAdjustment*). Tidak ada test yang
  menargetkan dev server.
- Unit test `testServerGuard` membuktikan `wpc`, `postgres`, `wpc_audit`, host
  remote, dan protokol non-postgres ditolak. Test ini hanya parsing URL.

### Diagnosis test DB per file (2026-12-12) — 28/28 file lulus

Dijalankan satu file per proses (`node node_modules/tsx/dist/cli.mjs --test
tests/db/<file>`), timeout 120 detik per file, env `WPC_TEST_DB=1` +
`WPC_TEST_DATABASE_URL=.../wpc_test_20261212`. **Tidak ada hang.**

| File | Test | Pass | Fail | Durasi |
|---|---|---|---|---|
| backupScheduler | 7 | 7 | 0 | 263 ms |
| collectPlanRoute | 12 | 12 | 0 | 925 ms |
| collectStoreOut | 9 | 9 | 0 | 617 ms |
| devicePairingValidation | 4 | 4 | 0 | 431 ms |
| deviceRegistration | 7 | 7 | 0 | 444 ms |
| kanbanQtySync | 2 | 2 | 0 | 228 ms |
| printAccess | 12 | 12 | 0 | 352 ms |
| printRecovery | 6 | 6 | 0 | 222 ms |
| printShiftAuth | 3 | 3 | 0 | 220 ms |
| qrPartNumberScan | 11 | 11 | 0 | 304 ms |
| queueCancelPrint | 12 | 12 | 0 | 218 ms |
| queueLabelPrint | 10 | 10 | 0 | 230 ms |
| queueNumbering | 4 | 4 | 0 | 223 ms |
| reportUsage | 4 | 4 | 0 | 231 ms |
| scan | 9 | 9 | 0 | 258 ms |
| scanCollect | 12 | 12 | 0 | 729 ms |
| scanIdempotency | 3 | 3 | 0 | 247 ms |
| scanPartNumberQueue | 6 | 6 | 0 | 692 ms |
| scanPending | 10 | 10 | 0 | 217 ms |
| scanProcess | 13 | 13 | 0 | 279 ms |
| scanRateLimit | 4 | 4 | 0 | 268 ms |
| scanRoute | 12 | 12 | 0 | 218 ms |
| shiftWindows | 4 | 4 | 0 | 239 ms |
| stage4Persist | 5 | 5 | 0 | 431 ms |
| stockAdjustmentConcurrency | 7 | 7 | 0 | 890 ms |
| stockAdjustmentHttp | 12 | 12 | 0 | 783 ms |
| transactionDeleteRoute | 2 | 2 | 0 | 227 ms |
| weeklyPlan | 15 | 15 | 0 | 976 ms |
| **Total** | **217** | **217** | **0** | — |

Kegagalan pada run pertama dan penyebabnya:

1. `weeklyPlan` 15 gagal 401 — token ditandatangani dengan secret produksi
   (`change-me-in-production`) sedangkan app test memakai `JWT_SECRET` dari
   guard. Diperbaiki: token memakai `process.env.JWT_SECRET`.
2. `collectStoreOut`, `scanCollect`, `scanPartNumberQueue` gagal karena test DB
   baru dimigrate tidak punya `ShiftConfig` aktif (sebelumnya test mengandalkan
   master data dev DB). Diperbaiki: `ensureActiveShifts()`.

Bukti isolasi: setelah suite, `wpc_test_20261212` berisi 2 baris `ShiftConfig`
fixture; User/Queue/Ledger/Scan/Plan = 0 (test membersihkan datanya sendiri).
Produksi `wpc` tidak berubah (lihat audit di bawah).

### Audit produksi pasca-insiden (read-only)

`current_database()` = `wpc`. Tabel Stage 3 ada 3/3. Kolom Stage 4 = 0.
`_prisma_migrations` = 27 record, terakhir Stage 3.

| Tabel | Baris |
|---|---|
| StockItem | 31 |
| LedgerEntry | 6 |
| QueueItem | 5 |
| CollectPlan | 0 |
| MaterialRequest | 5 |
| AuditLog | 9 |
| WeeklyProductionPlan / Line / Day | 0 / 0 / 0 |

`MAX(createdAt)` semua tabel operasional = `2026-12-11 08:10:13` — **tidak ada
tulisan baru sejak pengujian dimulai**. Audit kedua (setelah test:db
dihentikan) identik dengan audit pertama: tidak ada perubahan dari test.

### Full DB suite serial (2026-12-12) — LULUS

Command persis (tanpa kredensial):

```text
cd backend
node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 --test-timeout=120000 tests/db/*.test.ts
```

Env: `WPC_TEST_DB=1`, `WPC_TEST_DATABASE_URL` (loopback, database
`wpc_test_20261212`). Preflight sebelum suite:

```text
[preflight] database=wpc_test_20261212
[preflight] host=127.0.0.1 port=5432
[preflight] guard: OK, current_database() cocok
```

Hasil: **217 test, 217 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo**.
`duration_ms` 11.523,9 ms; wall clock 11,7 detik. Suites 2 (describe block).
Tidak ada hang, tidak ada kegagalan, tidak perlu relaunch.

Runner: `tsx --test` meneruskan `--test-concurrency=1` dan
`--test-timeout=120000` ke `node:test`. Timeout 120 detik berlaku per test
(watchdog setara), ditambah wall clock suite 11,7 dtk — jauh di bawah batas.

Setelah suite, audit test DB (read-only): `ShiftConfig` 2 baris (fixture
`ensureActiveShifts`, sengaja dipertahankan), User/QueueItem/LedgerEntry/
KanbanScanEvent/WeeklyProductionPlan*/ProductionPart/StockItem/
InventoryLocation/AuditLog = 0. Semua data test dibersihkan oleh test sendiri;
tidak ada cleanup manual.

### Status pelaksanaan test (terkini)

| Test | Status |
|---|---|
| Unit test backend | **256 pass, 0 fail** (247 + 9 test validator URL) |
| Test DB full suite serial (`--test-concurrency=1`) | **217 pass, 0 fail**, 11,5 dtk, tanpa hang |
| Test DB per file (28 file, sebelumnya) | 217 pass, 0 fail (dasar diagnosis) |
| Stage 4 persistence | 5/5 lulus di `wpc_test_20261212` |
| Typecheck + build | lulus |
| Full `test:db` lama (paralel) | dihentikan saat berjalan; penyebab terbukti: file paralel pada satu DB, diatasi dengan concurrency 1 |

`npm run test:db` default tetap paralel. Untuk verifikasi ulang, pakai command
serial di atas. Preflight `wpc_test_20261212` selalu OK.

## Stage 4 Algorithm Verification — 2026-12-12

Validasi independen algoritma Stage 4 sebelum persistence. Read-only: tanpa DB,
tanpa persistence, tanpa endpoint penulis, tanpa commit.

### Perintah yang dijalankan

| Perintah | Hasil |
|---|---|
| `npm test` backend (unit) | **237 pass, 0 fail** (termasuk 24 test kanban allocation baru) |
| `npm run typecheck` backend | lulus, 0 error |
| `npm run build` backend | lulus, exit 0 |
| `npx tsx verify-stage4.ts` | **57/57 cek independen lulus** |

### Verifikasi independen (verify-stage4.ts)

Expected value dihitung manual dari Stage 1 Revisi 3 §11-§13, bukan disalin dari
output implementasi. Ringkasan; bukti lengkap di STAGE-4 §13.

| Skenario | Expected (manual) | Aktual | Status |
|---|---|---|---|
| Overtime M=1000, tie-break 550/450 vs 560/440 | 550/450 menang via §12.6-3 (S1 spare 130 > 120; cost dan total OT seri) | S1=550, S2=450, spare 130/120 | OK |
| Overload M=1300 | backlog 5 kanban/50 pcs/50 menit, lalu 680/570; konservasi 130 kanban | sesuai | OK |
| Golden spec §12.4 F/G excess 50 | backlog 1×F+1×G = 50 menit/30 pcs (minimum) | sesuai | OK |
| S1-only 500 | teralokasi 500, norm 480/OT 20, tanpa OVERLOAD, backlog 0 | sesuai | OK |
| S1-only 700 | overload 20, backlog 2 kanban/20 pcs/20 menit, teralokasi 680 | sesuai | OK |
| S2-only 500 | teralokasi 500, norm 420/OT 80, tanpa OVERLOAD | sesuai | OK |
| S2-only 700 | overload 130, backlog 13 kanban/130 pcs/130 menit, teralokasi 570 | sesuai | OK |
| Load leveling berhasil | 600/100 → 350/350, 25 kanban pindah, tanpa warning | sesuai | OK |
| Load leveling ditolak (deadline / Minggu / holiday) | tetap 600/100 + LOAD_IMBALANCE | sesuai (3 skenario) | OK |
| Determinisme | 2 run identik | identik | OK |
| Konservasi pcs | masuk = teralokasi + backlog, semua skenario | sesuai | OK |
| Kanban parsial §8 | 105 pcs, k=10 → 11 kanban, parsial 5 pcs utuh | sesuai | OK |

### Temuan dan perbaikan saat verifikasi

1. **Bug single-shift overload di service** (diperbaiki): excess/overloadMinutes
   memakai cap 1250 untuk semua kasus → S1-only 700 menghasilkan backlog 0 siluman.
   Kini cap shift-spesifik.
2. Empat test kanban allocation awal gagal karena salah test (bukan salah algoritma):
   target 555 tak terjangkau granularity 10 menit; overload M=1300 dipanggil tanpa
   backlog DP; S1-only 500 menuntut warning OVERLOAD padahal di bawah cap;
   load leveling menaruh 10 menit (bukan 100) di hari kedua. Semua test dikoreksi.

### Yang belum diuji

- Persist hasil calculate ke DB (butuh migration Stage 4 + test DB terisolasi).
- Endpoint `/calculate` end-to-end dengan Prisma client Stage 4.
- Service-level single-shift overload setelah fix (butuh DB mock/integration test).

---

## Stage 3 Weekly Customer Collect Plan — 2026-12-11

Database test: `wpc_test_20261211`, PostgreSQL 18.7, `127.0.0.1:5432`.
Dibuat untuk run ini, dihapus setelah verifikasi.

### Unit Test

File: `backend/tests/unit/weeklyPlan.test.ts`. Hasil: 19 pass, 0 fail.

| Kelompok | Kasus |
|---|---|
| `getCollectDates` | workdays Mon-Sat, holiday skipped, periodStart/End inclusive, min 1 day |
| `splitEvenly` | remainder to earliest, exact division, total matches input |
| `getMasterDataStatus` | OK when cycleTime present, MISSING_CYCLE_TIME when null, issues JSON |
| `validateCreate` | Zod schema: Assy only, active, unique part, qty > 0, dates valid, min working day |
| `validateEdit` | same as create, plus status draft only |
| `validateCancel` | min 10 char reason, status draft only |

### Integration Test

File: `backend/tests/db/weeklyPlan.test.ts`. Hasil: 15 pass, 0 fail.

| # | Skenario | Hasil |
|---|---|---|
| 1 | GET /api/weekly-plan — admin can list plans | 200, list returned |
| 2 | GET /api/weekly-plan — operator can list plans | 200, list returned |
| 3 | POST /api/weekly-plan — admin creates draft plan with 2 parts | 201, plan + lines + days created |
| 4 | POST /api/weekly-plan — rejects non-Assy part | 422 |
| 5 | POST /api/weekly-plan — rejects inactive part | 422 |
| 6 | POST /api/weekly-plan — rejects duplicate part numbers | 409 |
| 7 | POST /api/weekly-plan — rejects invalid dates | 422 |
| 8 | POST /api/weekly-plan — rejects zero or negative quantity | 422 |
| 9 | GET /api/weekly-plan/:id — admin can get plan detail | 200, detail with lines + days |
| 10 | PATCH /api/weekly-plan/:id — admin can edit draft plan | 200, updated |
| 11 | PATCH /api/weekly-plan/:id — rejects edit on non-draft plan | 400 |
| 12 | POST /api/weekly-plan/:id/cancel — admin can cancel draft plan | 200, status cancelled |
| 13 | POST /api/weekly-plan/:id/cancel — rejects cancel on non-draft plan | 400 |
| 14 | POST /api/weekly-plan/:id/cancel — rejects short reason | 422 |
| 15 | POST /api/weekly-plan — operator forbidden from creating | 403 |

### Test yang dijalankan

| Perintah | Hasil |
|---|---|
| `npm run test:db:preflight` | guard OK, `current_database()` = `wpc_test_20261211` |
| `npx prisma migrate deploy` (database test) | 27 migrasi (termasuk weekly plan), sukses |
| `npx tsx --test tests/unit/weeklyPlan.test.ts` | 19 pass, 0 fail |
| `npx tsx --test tests/db/weeklyPlan.test.ts` | 15 pass, 0 fail |
| `npm test` backend (unit) | 193 pass, 0 fail |
| `npm run typecheck` backend | lulus |
| `npm run build` backend | lulus |
| `npx prisma validate` | schema valid |
| `npm test` frontend | lulus (existing) |
| `npm run typecheck` frontend | lulus |
| `npm run build` frontend | lulus |
| Audit `wpc` sebelum/sesudah | schema weekly tables ada, data baseline tidak berubah |
| Database test `wpc_test_20261211` | dihapus setelah run, `wpc` tetap ada |

---

## Catatan Revisi Stage 3 — 2026-12-11

Beberapa perbaikan koreksi setelah review:

1. **Cancel reason minimum length**: Diperbarui dari 3 ke 10 karakter sesuai requirement (backend `weeklyPlan.ts` line 148, frontend `WeeklyPlanListPage.tsx` line 89-92).

2. **List page authorization**: Diperbaiki frontend `WeeklyPlanListPage.tsx` untuk mengizinkan semua role terautentikasi melihat daftar rencana, bukan hanya Admin. Actions (edit, cancel, buat) tetap hanya untuk Admin.

3. **Type `WeeklyPlanFilters`**: Ditambahkan ke `frontend/src/types/index.ts`.

4. **Unit test**: Diperbarui untuk menguji minimal 10 karakter cancel reason.

---

## Stage 2 verification execution — 2026-12-11

Database test: `wpc_test_20261211_ca4e0e`, PostgreSQL 18.7, `127.0.0.1:5432`.
Dibuat untuk run ini, dihapus setelah verifikasi.

### Guard database

| Pemeriksaan | Bukti |
|---|---|
| `npm run test:db` tanpa `WPC_TEST_DB=1` | 24 file berhenti, exit 1, pesan `[test-db-guard] DITOLAK: WPC_TEST_DB=1 wajib` |
| URL menunjuk database `wpc` | ditolak sebelum koneksi: `nama database harus cocok /^wpc_test_.../` |
| Preflight | `database=wpc_test_20261211_ca4e0e`, `host=127.0.0.1 port=5432`, guard OK |
| Verifikasi guard | `SELECT current_database()` cocok dengan nama database test |

### Migrasi dan fixture pada database test

- `npx prisma migrate deploy` dengan `DATABASE_URL` database test: 26 migrasi repo
  diterapkan, sukses. Tidak ada migrasi baru.
- Fixture: `StockItem` `TEST-S2-*`, user `s2test_*`, stock awal 100.
- Cleanup hanya di database test. Setelah suite: 0 baris fixture tersisa.

### Concurrency test (dua koneksi PostgreSQL nyata)

File: `backend/tests/db/stockAdjustmentConcurrency.test.ts`. Hasil: 7 pass, 0 fail.

| Skenario | Hasil aktual |
|---|---|
| A. Dua adjustment bersamaan, part sama | 200 + 200; 2 ledger, 2 audit; saldo akhir salah satu target; jumlah delta = selisih saldo; balance ledger terakhir = store; terdeteksi ≥2 backend aktif |
| B. Key sama, payload sama | 200 + 409 `DUPLICATE_SAME_OPERATION`; 1 ledger, 1 audit; saldo 120 |
| C. Key sama, payload berbeda | 200 + 409 `IDEMPOTENCY_CONFLICT`; 1 ledger, 1 audit |
| D. Key sama, dua Part Number berbeda | **kedua request 200 (double apply)**; ledger/audit sesuai jumlah sukses. Gap terkonfirmasi. |
| E. Sukses lalu retry | retry 409 `DUPLICATE_SAME_OPERATION`; ledger tetap 1 |
| F1. Gagal sebelum movement | 400; saldo tidak berubah; 0 ledger; 0 audit |
| F2. Rollback setelah movement | transaksi gagal; saldo kembali; 0 ledger |

Skenario D tidak dianggap lulus sebagai jaminan idempotency global. Status Stage 2:
**Verification Complete — Known Limitation**.

### HTTP E2E

File: `backend/tests/db/stockAdjustmentHttp.test.ts`, `app.listen(0)` + `fetch`.
Hasil: 12 pass, 0 fail.

| # | Skenario | Hasil |
|---|---|---|
| 1 | Admin adjustment valid | 200, saldo +3 ledger benar, audit dibuat |
| 2 | Leader | 403, tanpa tulisan |
| 3 | Operator | 403, tanpa tulisan |
| 4 | Input invalid (tanpa nilai, negatif, pecahan, part kosong, reason kosong) | 422 untuk 6 kasus, tanpa tulisan |
| 5 | Saldo akhir negatif | 400, tanpa ledger/audit |
| 6 | Delta nol | 400, tanpa ledger/audit |
| 7 | Duplicate request | 409 same-operation, ledger tetap 1 |
| 8 | Payload beda, key sama | 409 `IDEMPOTENCY_CONFLICT`, ledger tetap 1 |
| 9 | Pesan konflik | `code` + `message` jelas |
| 10 | Actor dan alasan | `LedgerEntry.user` = admin, audit detail memuat alasan dan `+15 pcs` |
| 11 | Konsistensi error | setelah dua error, saldo/ledger utuh; operasi valid berikutnya konsisten |
| 12 | Part tidak ditemukan | 404, tanpa tulisan |

Skenario UI nomor 12–15 (input kosong, pending di luar filter, retry key, key baru)
dibuktikan test frontend statis `frontend/tests/stockBaselineSafety.test.ts`.

### Test yang dijalankan

| Perintah | Hasil |
|---|---|
| `npm run test:db:preflight` | guard OK, `current_database()` cocok |
| `npx prisma migrate deploy` (database test) | 26 migrasi, sukses |
| `npx tsx --test tests/db/stockAdjustmentConcurrency.test.ts` | 7 pass, 0 fail |
| `npx tsx --test tests/db/stockAdjustmentHttp.test.ts` | 12 pass, 0 fail |
| `npm test` backend (unit) | 174 pass, 0 fail |
| `npm run typecheck` backend | lulus |
| `npm run build` backend | lulus |
| `npx prisma validate` | schema valid |
| `npm test` frontend | 198 pass, 0 fail |
| `npm run typecheck` frontend | lulus |
| `npm run build` frontend | lulus |
| `git diff --check` | bersih |

### Test yang tidak dijalankan

| Test | Alasan |
|---|---|
| 22 suite DB lama (`tests/db/*` selain dua file Stage 2) | membutuhkan master data seed; di luar scope Stage 2. Sudah di-guard dan tidak berjalan tanpa env test. |
| Uji UI browser (Playwright) | dependency belum ada, belum disetujui |
| Fault injection setelah movement lewat HTTP | tidak ada hook; diuji lewat rollback transaksi Prisma nyata (F2) |

### Bukti database operasional tidak tersentuh

- Audit read-only `wpc` sebelum dan sesudah run: `ProductionPart` 31, `StockItem` 31,
  `KanbanPartConfig` 26, `BomComponent` 55, `Routing` 5, `QueueItem` 3,
  `LedgerEntry` 4, `MaterialRequest` 5, `AuditLog` 7, `User` 6.
- Baris baru sejak 2026-12-11: 0 di ledger, audit, queue.
- 0 baris `TEST-*` dan 0 user `s2test_*` di `wpc`.
- Database test di-drop setelah run; `wpc` tetap ada.

## Stage 2 verification plan — 2026-12-11

Tidak ada test yang dijalankan pada langkah ini. Hanya audit konfigurasi dan
penyusunan rencana. Tidak ada koneksi tulis ke database.

### Audit konfigurasi

| Pemeriksaan | Hasil |
|---|---|
| Script backend | `tsx --test tests/*.test.ts` mencakup test DB |
| Prisma URL | `env("DATABASE_URL")`, tidak ada URL test |
| `.env.test` | tidak ada |
| PrismaClient | singleton, tanpa dependency injection |
| Express app | diekspor dari `app.ts`; bisa listen ephemeral |
| HTTP test | pola tersedia (`collectPlanRoute.test.ts`) |
| Guard DB | tidak ada |
| Default URL test | 11 file memakai `??= '...wpc?schema=public'` |
| Browser E2E | tidak ada (tanpa Playwright/Cypress) |

### Test yang dijalankan

Tidak ada. Perintah aman yang masih berlaku hanya typecheck, build,
`prisma validate`, `tests/stockAdjustment.test.ts`, dan test frontend.

### Test yang belum bisa dijalankan

| Test | Alasan |
|---|---|
| Concurrency A–F | butuh database test terisolasi + guard |
| HTTP E2E endpoint adjustment | Prisma singleton tanpa DB terisolasi |
| UI browser E2E | browser otomasi belum terpasang |
| Fault injection setelah movement | butuh hook/service refactor |

Rincian skenario dan bukti kelulusan ada di
[STAGE-2-FINAL-VERIFICATION-PLAN.md](./STAGE-2-FINAL-VERIFICATION-PLAN.md).

## Stage 2 revisi keamanan — 2026-12-11

Audit database read-only dan test aman. Full backend `npm test` TIDAK dijalankan
pada revisi ini.

### Audit database read-only

| Pemeriksaan | Hasil |
|---|---|
| `ProductionPart` | 31, sama baseline |
| `StockItem` | 31, sama baseline |
| `KanbanPartConfig` | 26, sama baseline |
| `BomComponent` | 55, sama baseline |
| `Routing` | 5, sama baseline |
| `QueueItem` | 3, sama baseline |
| `LedgerEntry` | 4, sama baseline |
| `MaterialRequest` | 5, semuanya seed 2026-12-07 |
| `AuditLog` | 7, terakhir 2026-12-10 |
| Record `TEST-*` | 0 |
| Baris baru sejak 2026-12-11 | 0 di ledger, audit, queue, material, collect plan, request, buffer, box, scan event |

Metode: query Prisma `count`/`findMany` read-only. Tidak ada cleanup, seed,
migration, reset, truncate, atau perubahan `DATABASE_URL`.

### Test yang dijalankan

| Perintah | Lokasi | Hasil |
|---|---|---|
| `npm run typecheck` | `backend` | lulus |
| `npm run build` | `backend` | lulus |
| `npx prisma validate` | `backend` | schema valid |
| `npx tsx --test tests/stockAdjustment.test.ts` | `backend` | 17 pass, 0 fail |
| `npm run typecheck` | `frontend` | lulus |
| `npm run build` | `frontend` | lulus, 1780 modul |
| `npm test` | `frontend` | 198 pass, 0 fail |

### Test yang dilewati

| Test | Alasan |
|---|---|
| Backend `npm test` penuh | menjalankan 18 file yang menulis database `public` |
| Test konkurensi dua koneksi | tidak ada database uji terisolasi yang terverifikasi |
| Uji HTTP end-to-end endpoint adjustment | tidak ada server uji terisolasi |

Test mock membuktikan logika guard dan signature, bukan perilaku race PostgreSQL.

### Koreksi laporan sebelumnya

Laporan Stage 2 tanggal 2026-12-11 menyebut full backend `npm test` dijalankan
(348 pass). Itu benar terjadi dan tidak sesuai aturan keamanan. Perintah itu tidak
dijalankan lagi. Audit read-only menunjukkan tidak ada sisa data test, tetapi
laporan lama tidak boleh dijadikan bukti bahwa database aman.

## Stage 2 — 2026-12-11

Source code berubah. Test dijalankan pada repo utama dengan database default
`public`. Test baru (`stockAdjustment.test.ts`) tidak membuka koneksi database.
Perintah `npm test` menjalankan seluruh suite, termasuk 18 file lama yang menulis
database; file-file itu memakai data `TEST-*` dan melakukan cleanup sendiri.

| Perintah | Lokasi | Hasil |
|---|---|---|
| `npm run typecheck` | `backend` | lulus, tanpa error |
| `npm run build` | `backend` | lulus |
| `npx prisma validate` | `backend` | schema valid |
| `npm test` | `backend` | 348 pass, 0 fail, 0 skipped (4 suite) |
| `npm run typecheck` | `frontend` | lulus, tanpa error |
| `npm run build` | `frontend` | lulus, 1779 modul, vite 5.4.21 |
| `npm test` | `frontend` | 190 pass, 0 fail, 0 skipped |

### Test baru: `backend/tests/stockAdjustment.test.ts` (13 test, tanpa DB)

| Kelompok | Kasus |
|---|---|
| `applyStockMovement` | stok tidak cukup menolak tanpa ledger; mutasi sukses menulis satu ledger |
| `stockStatus` | empty, low, full, safe |
| Adjustment | delta positif, delta negatif, delta nol tetap menulis satu ledger |
| Permission | hanya role admin lolos; leader dan operator ditolak |
| Idempotency | key duplikat terdeteksi; key berbeda lolos; tanpa key tidak ada cek duplikat |
| Guard negatif | hasil negatif ditolak; hasil nol diterima; hasil positif diterima |

Catatan cakupan: test di atas adalah unit test logika. Route Express tidak diuji
end-to-end lewat HTTP karena harness test repo belum punya server uji terisolasi.
Penolakan role diverifikasi dari aturan `requireRole('admin')` di route.

### Tidak dijalankan / tidak dicek

- Tidak ada pengujian manual terhadap backend `http://127.0.0.1:4000/api`
  atau UI `http://127.0.0.1:5173/` pada Stage 2.
- Tidak ada test beban atau konkurensi nyata di PostgreSQL. Race idempotency
  dicegah lewat `SELECT ... FOR UPDATE` + cek di dalam transaksi, bukan diuji
  dengan dua koneksi bersamaan.

## Stage 1 revisi 3 — 2026-12-10

Tidak ada test source code yang dijalankan ulang. Tidak ada source code yang berubah.
Tidak ada test baru.

Yang dilakukan: verifikasi manual tujuh contoh, bukti source code untuk A-02.

| Pemeriksaan | Sumber | Hasil |
|---|---|---|
| Target normal `M=200` | manual | S1 130, S2 70, sisa 350/350 |
| Target normal `M=600` | manual | S1 330, S2 270, sisa 150/150 |
| Target normal `M=780` | manual | S1 420, S2 360, sisa 60/60 |
| Target overtime `M=1.000` | manual | S1 555, S2 445, sisa OT 125/125 |
| Kanban 6 × 19,5 menit | manual | 5:1, selisih sisa normal 18 menit |
| Contoh 4 total | manual | 1.005 pcs, 101 kanban, S1 655 + S2 350, backlog 0 terbukti |
| Contoh 6 overload | manual | M=1.300, alokasi 1.250, backlog 50 menit = 30 pcs |
| Tie-break Contoh 4 | manual | 4 kandidat, pilih 135/70 selisih 5 |
| `StockItem.buffer` Assy | query read-only | semua 0 |
| `safetyStock` Assy | `seed.ts` baris 405 | `max(packaging, ceil(maxStore × 0.15))` |
| `InventoryLocation` | schema | hanya `capacity Int`, tanpa jam buffer |

Query hanya `select`. Tidak ada insert, update, delete, seed, atau migration.

Koreksi hitungan yang dicatat:
- Contoh 1 lama: 106,67/93,33 → 130/70
- Contoh 2 lama: 537,14/462,86 → 555/445
- Contoh 6 lama: overload 0 → backlog 50 menit / 30 pcs
- Contoh 4: target 132,5/72,5 tanpa kandidat → tabel 4 kandidat, pilih 135/70

Rencana test engine ada di `STAGE-1-BUSINESS-RULES.md` bagian 20 (28 kasus).

## Stage 1 revisi — 2026-12-10

Tidak ada test source code yang dijalankan ulang. Tidak ada source code yang berubah.
Tidak ada test baru.

Yang dilakukan hanya verifikasi ulang contoh hitungan secara manual, dan
pemeriksaan bukti source code untuk A-02.

| Pemeriksaan | Sumber | Hasil |
|---|---|---|
| Target normal `M=200` | manual | S1 130, S2 70, sisa 350/350 |
| Target normal `M=600` | manual | S1 330, S2 270, sisa 150/150 |
| Target normal `M=780` | manual | S1 420, S2 360, sisa 60/60 |
| Target overtime `M=1.000` | manual | S1 555, S2 445, sisa OT 125/125 |
| Kanban 6 × 19,5 menit | manual | 5:1, selisih sisa normal 18 menit |
| Kanban parsial 5 pcs | manual | 101 unit, 1.005 pcs, 0 backlog |
| Rebalancing 50 menit | manual | 1 kanban G + 1 kanban F = 30 pcs |
| `StockItem.buffer` Assy | query read-only | semua 0 |
| `safetyStock` Assy | `seed.ts` baris 405 | `max(packaging, ceil(maxStore × 0.15))` |
| `InventoryLocation` | schema | hanya `capacity Int`, tanpa jam buffer |

Query hanya `select`. Tidak ada insert, update, delete, seed, atau migration.

Koreksi hitungan yang dicatat: contoh lama memakai 106,67/93,33 (M=200)
dan 537,14/462,86 (M=1.000); diganti 130/70 dan 555/445.

Rencana test engine ada di `STAGE-1-BUSINESS-RULES.md` bagian 20 dan akan
dijalankan pada Stage 4.

## Stage 1 — 2026-12-10

Stage 1 tidak menambah atau mengubah test. Tidak ada source code yang berubah.

| Perintah | Lokasi | Hasil |
|---|---|---|
| — | — | tidak dijalankan, stage dokumentasi |

Pemeriksaan manual yang dilakukan:

- `KOMPOSISI RB.G.xlsx` sheet `Komposisi`: 22 kolom, 56 baris, tanpa kolom
  cycle time. Kolom 5 dan 10 adalah spacer kosong.
- Sheet `Jam Kerja`: kolom G berisi 0,147916666666667 (General) untuk Shift 1
  dan 2,5 untuk Shift 2.
- `backend/prisma/seed.ts`: cycle time dibaca dari `row[5]` dan `row[10]`;
  overtime dihitung `Math.round(nilai × 60)`.
- `backend/src/routes/master.ts`: endpoint cycle time ada, route shift belum
  menulis audit.
- `frontend/src/pages/master/CycleTimePage.tsx`: satuan detik/pcs dan tampilan
  efisiensi 85%.

Rencana test engine ada di `STAGE-1-BUSINESS-RULES.md` bagian 19 dan akan
dijalankan pada Stage 4.

Catatan: nomor bagian rencana test pada dokumen Revisi 2 adalah bagian 20.

## Stage 0 — 2026-12-10

Lingkungan: Windows, Node sesuai repo, database `public` read-only.

| Perintah | Lokasi | Hasil |
|---|---|---|
| `npx prisma validate` | `backend` | schema valid |
| `npm run typecheck` | `backend` | lulus, tanpa error |
| `npm run build` | `backend` | lulus |
| `npm run typecheck` | `frontend` | lulus, tanpa error |
| `npm run build` | `frontend` | lulus, 1778 modul, vite 5.4.21 |
| `npm test` (unit non-DB) | `backend` | 202 pass, 0 fail, 0 skipped |
| `npm test` | `frontend` | 190 pass, 0 fail, 0 skipped |

### Cakupan test backend yang dijalankan

18 file test yang menyentuh database dikecualikan agar schema `public` tidak berubah:

```text
collectPlanRoute, collectStoreOut, devicePairingValidation, deviceRegistration,
kanbanQtySync, qrPartNumberScan, queueLabelPrint, scan, scanCollect,
scanIdempotency, scanPartNumberQueue, scanPending, scanProcess, scanRateLimit,
scanRoute, schemaCollectPlan, shiftWindows, stock
```

Sisanya 30 file dijalankan dan lulus.

### Cakupan test frontend

31 file test dijalankan seluruhnya dan lulus. Sifatnya sebagian besar pemeriksaan
struktur dan kontrak (import, wiring API, aturan UI), bukan test perhitungan engine.

### Catatan

- Belum ada test untuk perhitungan perencanaan karena engine belum ada.
- Belum ada test beban atau performa.
- Test integrasi database harus dijalankan di database uji terisolasi pada stage
  berikutnya, bukan di schema `public`.

## Template untuk stage berikutnya

Setiap stage wajib mencatat:

```text
Tanggal:
Stage:
Perintah:
Hasil (pass/fail/skip):
File test baru:
Regresi yang dicek:
Catatan:
```
