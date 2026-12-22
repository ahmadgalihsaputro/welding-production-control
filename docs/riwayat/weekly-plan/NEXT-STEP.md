# Next Step

## Posisi sekarang

Stage 0 selesai. Stage 1 **Revisi 3, Ready for Approval** dengan keputusan
A-01..A-12 difinalkan 2026-12-11. Stage 2 **Verification Complete — Known Limitation**.
Stage 3 **Verification Complete** (2026-12-11).
Stage 4 **teknis selesai, tetapi audit kesiapan bisnis 2026-12-12 menyatakan
NO-GO operasional** ([STAGE4-READINESS-AUDIT.md](./STAGE4-READINESS-AUDIT.md)):
unit 256/256, full DB suite serial 217/217 lulus (11,5 dtk), Stage 4 persistence
5/5 di `wpc_test_20261212`, typecheck + build lulus. Yang belum siap:
A-02/A-06/A-08 belum diputuskan, 5 part cycle time NULL, demand belum mengurangi
stok, `productionDate = collectDate`, shift/kalender hard-code, approval/release
belum ada; endpoint approval/release sudah ada di backend tetapi tertutup gate
`STAGE4_PERSIST_ACTIVATED = false`. Migration produksi **belum diterapkan** —
menunggu persetujuan eksplisit.
Backup project sebelum perubahan: `C:\Users\HP ENVY\Downloads\BUILD\_backup\wpc-20261212-082254`.

Lembar keputusan user: [STAGE4-USER-DECISIONS.md](./STAGE4-USER-DECISIONS.md).
Bahan analisis lengkap: [STAGE4-BUSINESS-DECISION-PACK.md](./STAGE4-BUSINESS-DECISION-PACK.md).
Audit & implementasi `plannedQtyPcs`: [STAGE4-PLANNED-QTY-SEMANTICS.md](./STAGE4-PLANNED-QTY-SEMANTICS.md) dan [STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md](./STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md) (PQ-01 Opsi C & PQ-02 Opsi A selesai diimplementasi 2026-12-12).
Verifikasi end-to-end: [STAGE4-PLANNED-QTY-VERIFICATION.md](./STAGE4-PLANNED-QTY-VERIFICATION.md).

### Demo UI Stage 4 (diperbarui 2026-12-12)
UI demo dikembangkan untuk memverifikasi plannedQtyPcs:
- **Tema welding department:** warna oranye (#ff6600) untuk banner dan button.
- **Ringkasan Total:** demand, allocated, backlog, S1, S2, overtime, spare, status.
- **Alokasi per hari:** kolom baru Daily demand, plannedQtyPcs, backlog, spare, serta baris validasi `✓ plannedQtyPcs = S1 + S2` dan `✓ demand = allocated + backlog`.
- **Per part per shift:** sudah ada (Tanggal, Part, Shift, Pcs, Menit, Overtime).
- **Draft:** simpan, daftar, baca draft di memori (maks 20).

### Browser Acceptance Test (2026-12-12)
Playwright tidak tersedia; validasi via HTTP + manual browser check:
- Server demo start dengan `WPC_STAGE4_DEMO=1` di port 4314/4315 ✓
- Halaman & banner "DEMO DATA — BUKAN DATA AKTUAL PRODUKSI" ✓
- 5 part dummy (5220AU50, 5220BA42, 75110B000P, 75110C000P, 75114W000P) + cycle time ✓
- Input demand → Calculate → hasil per hari, per part, per shift ✓
- plannedQtyPcs = S1 + S2 terverifikasi semua baris (True) ✓
- allocated + backlog = demand terverifikasi per hari (True) — normal & overload ✓
- Skenario normal (650 pcs) → OK, overload (15000 pcs) → OVERLOAD + backlog ✓
- Draft save/list/read API ✓, in-memory (hilang restart) ✓
- Refresh halaman → draft hilang (in-memory design) ✓
- UI responsive (desktop/mobile CSS) ✓
- Bug UI: **tidak ada**
- Unit 280/280 pass, typecheck/build pass, tanpa perubahan produksi, tanpa commit/push

**Langkah berikutnya: menunggu keputusan bisnis user (A-08, A-02, A-06, Master Data, ShiftConfig, ProductionCalendar).** PQ-01 dan PQ-02 sudah selesai. Browser test selesai. Jangan mengubah source bisnis sebelum lembar keputusan diisi dan disetujui.

1. Pertahankan `wpc_test_20261212` (2 baris `ShiftConfig` fixture). Penghapusan
   butuh instruksi terpisah; jangan hapus lewat test.
2. User mengisi `STAGE4-USER-DECISIONS.md`: A-08, A-02, A-06, Master Data cycle
   time, ShiftConfig, dan ProductionCalendar.
3. Setelah dijawab: periksa kelengkapan dan konsistensi jawaban. Jika ada yang
   belum jelas, kembalikan ke user; jangan mengisi sendiri.
4. Baru setelah keputusan nyata ada: perbarui `DECISIONS.md` sesuai jawaban user.
   Jangan mengubah status Accepted yang sudah ada.
5. Setelah keputusan dan data lengkap: siapkan konfigurasi resmi (kalender,
   koreksi `ShiftConfig` S1 9 → 200 secara terkontrol dengan audit).
6. Setelah itu: lakukan perubahan source yang diperlukan (kalender, shift,
   buffer/net requirement, A-06, `operationalReady`).
7. Verifikasi: unit golden, integration kalender/libur/shift nonaktif, buffer,
   persistence, approval, release, lalu migration dry-run di database uji.
8. Migration produksi `wpc` hanya setelah persetujuan eksplisit dan verifikasi.
   UI Stage 5 dan approval/release Stage 6 menunggu persetujuan terpisah.
9. Untuk verifikasi ulang suite DB, pakai command serial:
   `tsx --test --test-concurrency=1 --test-timeout=120000 tests/db/*.test.ts`.
   `npm run test:db` default paralel — jangan dipakai pada satu DB bersama.

Git:

- Branch `main`, commit `d1d3b6e`.
- Perubahan belum di-commit dan belum di-push.
- Source berubah Stage 2: `backend/src/routes/inventory.ts`,
  `backend/src/lib/stock.ts`,
  `backend/tests/stockAdjustment.test.ts` (baru),
  `frontend/src/lib/inventoryApi.ts`,
  `frontend/src/lib/stockBaseline.ts` (baru),
  `frontend/src/pages/inventory/StockBaselinePage.tsx` (baru),
  `frontend/tests/stockBaselineSafety.test.ts` (baru),
  `frontend/src/App.tsx`, `frontend/src/data/navigation.ts`.
- Source berubah Stage 3: `backend/prisma/schema.prisma`, `backend/prisma/migrations/20261211042903_add_weekly_production_plan/`,
  `backend/src/lib/weeklyPlan.ts` (baru), `backend/tests/unit/weeklyPlan.test.ts` (baru),
  `backend/src/routes/weeklyPlan.ts` (baru), `backend/tests/db/weeklyPlan.test.ts` (baru),
  `backend/src/app.ts` (register route),
  `frontend/src/types/index.ts`, `frontend/src/lib/weeklyPlanApi.ts` (baru),
  `frontend/src/lib/weeklyPlanLib.ts` (baru), `frontend/src/lib/utils.ts`,
  `frontend/src/data/navigation.ts`, `frontend/src/pages/production/WeeklyPlanListPage.tsx` (baru),
  `frontend/src/pages/production/WeeklyPlanFormPage.tsx` (baru), `frontend/src/App.tsx`.
- Dokumen berubah di `docs/superpowers/weekly-production-planning/`.

## Yang berubah di Revisi 3 (tambahan dari Revisi 2)

- Contoh 4 diverifikasi total 1.005 pcs/menit/101 kanban, backlog 0 terbukti.
- Contoh 6 dikoreksi: `M = 1.300` → alokasi 1.250, backlog 50 menit = 1 kanban G + 1 kanban F = 30 pcs.
- `M` didefinisikan eksplisit sebagai beban per tanggal produksi.
- Overload memilih backlog dengan pcs minimum via DP/knapsack.
- Tie-break tunggal ditetapkan dan dipakai di Contoh 4.
- Usulan Proposed A-06: "satu hari kerja sebelumnya" (bagian 9.3a) → 11–17 Desember.
- Usulan Proposed A-12: `Unplanned Collect` tanpa QueueItem, Store Out sekali (bagian 14.7a).
- Rekonsiliasi revisi memetakan status queue ke tindakan (bagian 14.3).
- Tujuh contoh (Contoh 7 load leveling ditambahkan).
- `REVIEW FINDINGS` R-14 sampai R-20 ditambahkan.
- Status: **Ready for Approval**.

## Keputusan yang masih menunggu

### Blocker (menunggu keputusan pengguna)

| ID | Pertanyaan | Kenapa blocker |
|---|---|---|
| A-02 | Buffer 4 jam disimpan di field apa? Sudah termasuk di `safetyStock`? | memblokir kalkulasi buffer otomatis, bukan stock baseline dasar |
| A-06 | Offset tanggal produksi terhadap tanggal collect: berapa hari, kalender atau hari kerja? Usulan Proposed: "satu hari kerja sebelumnya". | jangan mengarang lead time |
| A-08 | Apakah cycle time sudah termasuk efisiensi 85%? | memblokir production planning engine |
| A-12 | Scan kanban tanpa queue saat mode `store-out-only`: reject atau catat unplanned? Usulan Proposed: `Unplanned Collect`, Store Out sekali, tanpa QueueItem. | menyangkut Stage 7 |

### Accepted (2026-12-11)

A-01, A-03, A-04, A-05, A-07, A-09, A-10, A-11. Detail di
[DECISIONS.md](./DECISIONS.md).

### Pekerjaan data terkontrol (bukan pertanyaan bisnis)

| ID | Pekerjaan |
|---|---|
| A-01 | Selaraskan kerja overtime S1: 200 menit resmi, sel Excel 213 menit, DB 9 menit. Perbaiki workbook/seed/config secara terkontrol dengan audit. Jangan seed sekarang. |

## Stage 2 — Stock baseline (Verification Complete — Known Limitation)

Yang sudah dikerjakan:

1. `POST /api/inventory/adjustment` menjadi admin-only di route.
2. Adjustment memakai `newStore` absolut (hasil hitung fisik) atau `qty`;
   `delta = newStore − store`, `delta = 0` ditolak tanpa ledger.
3. Semua perubahan lewat `applyStockMovement` → `LedgerEntry` + `AuditLog`
   dalam satu transaksi.
4. `idempotencyKey` opsional; duplikat hanya dianggap sukses bila backend
   membuktikan part + signature sama; selain itu 409 konflik.
5. Halaman `/inventory/baseline` (menu Admin): input kosong invalid, nol harus
   eksplisit, pending changes dihitung dari seluruh data, key per operasi.
6. Unit test `stockAdjustment.test.ts` (17 test), frontend safety test (8 test).
7. Test backend dipisah: `tests/unit` (tanpa DB) dan `tests/db` (guard wajib).
   Perintah `npm test` hanya unit; `npm run test:db` hanya DB dengan guard.

Status verifikasi (dieklusikan 2026-12-11):

- Database test `wpc_test_20261211_ca4e0e` dibuat, 26 migrasi repo diterapkan,
  guard terbukti menolak tanpa `WPC_TEST_DB=1` dan menolak database `wpc`,
  lalu database test dihapus.
- Concurrency A–F: 7 pass. HTTP E2E: 12 pass. Backend unit 174 pass.
  Frontend 198 pass. Typecheck/build/validate lulus.
- Audit read-only `wpc` sebelum/sesudah: jumlah baseline sama, 0 baris baru.
- **Gap terkonfirmasi**: skenario D (key sama untuk dua Part Number berbeda
  secara bersamaan) membuat dua-duanya sukses (double apply).
- Keterbatasan: dedup idempotency memakai teks `AuditLog`, tanpa unique
  constraint global. Jaminan hanya per Part Number.
- Rincian: [STAGE-2-FINAL-VERIFICATION-PLAN.md](./STAGE-2-FINAL-VERIFICATION-PLAN.md),
  [TEST-REPORT.md](./TEST-REPORT.md#stage-2-verification-execution--2026-12-11).

Keputusan pengguna yang masih dibutuhkan untuk menutup gap:

1. Setujui tabel/kolom idempotency dengan unique constraint global
   (rancangan ada di dokumen rencana), lalu migration terpisah.
2. Sebelum itu, batasi key agar unik per Part Number dan jangan pakai key yang
   sama lintas part.
3. Opsional: Playwright untuk UI browser E2E.

## Stage 3 — Weekly Customer Collect Plan (Verification Complete — 2026-12-11)

Yang sudah dikerjakan:

1. **Schema & Migration**: 3 model baru (`WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay`) + relasi. Migration `20261211042903_add_weekly_production_plan` applied to production `wpc`.
2. **Core Library** (`backend/src/lib/weeklyPlan.ts`):
   - Collect dates dari `AppSetting production-calendar` (workdays `[1..6]`, `holidays`), bukan A-06 offset
   - Distribusi harian: `splitEvenly(total, days)` — remainder ke tanggal paling awal
   - Validasi master data: cycle time missing → `masterDataStatus: 'MISSING_CYCLE_TIME'`, `masterDataIssues: { cycleTime: 'missing' }`; draft tetap bisa disimpan
   - Zod schema create/edit/cancel
   - 19 unit test pass
3. **API Routes** (`backend/src/routes/weeklyPlan.ts`):
   - `GET /api/weekly-plan` — list (all authenticated roles)
   - `GET /api/weekly-plan/:id` — detail (all authenticated roles)
   - `POST /api/weekly-plan` — create draft (admin only)
   - `PATCH /api/weekly-plan/:id` — edit draft (admin only, status draft only)
   - `POST /api/weekly-plan/:id/cancel` — cancel draft (admin only, min 10 char reason, status draft only)
4. **Validation**: Hanya part Assy aktif, unique per plan, `customerCollectQty > 0`, `periodStart <= periodEnd`, min 1 working day.
5. **Master Data Snapshot** di line: `model`, `line`, `qtyPerKanban` (dari `packaging` atau `KanbanPartConfig`), `kanbanRequired`, `cycleTimeSeconds`, `masterDataStatus`, `masterDataIssues`.
6. **Integration Tests** (`backend/tests/db/weeklyPlan.test.ts`): 15 test, 15 pass (create, list, detail, edit, cancel, auth, validation).
7. **Frontend**:
   - Types: `WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay`, `PartMaster`, `CreateWeeklyPlanRequest`, `EditWeeklyPlanRequest`, `CancelWeeklyPlanRequest`, `MasterDataSnapshot`, `WeeklyPlanFilters`
   - API client: `frontend/src/lib/weeklyPlanApi.ts`
   - Lib: `frontend/src/lib/weeklyPlanLib.ts` (splitEvenly, generateWorkingDays), `utils.ts` (formatDateIndo, parseDateOnly)
   - Pages: `WeeklyPlanListPage.tsx` (filter status, aksi Edit/Cancel), `WeeklyPlanFormPage.tsx` (create/edit, validasi client-side, preview distribusi)
   - Navigation: Menu Admin "Weekly Production Plan"
   - Routes: `/production/weekly-plan`, `/production/weekly-plan/create`, `/production/weekly-plan/edit/:id`
8. **Verification**: Backend unit 193 pass, integration 15 pass, frontend build pass, backend typecheck pass, prisma validate pass. Test DB `wpc_test_20261211` created, tests run, dropped. Production `wpc` unchanged. Migrasi sudah diterapkan ke `wpc` sebelum persetujuan.
9. **Production fields** (`productionDate`, `targetShift`, `plannedQtyPcs`, `allocationStatus`, `releaseKey`, `releasedAt`) nullable dan unused until Stage 4.
10. **Audit migration produksi**: 3 tabel weekly ada, migration tercatat, 0 baris data. Cancel reason min 10 char diverifikasi. List page auth sudah benar (semua role).

**Status verifikasi:**
- Database test `wpc_test_20261211_verify` dibuat, migrasi repo diterapkan, semua test lulus, database dihapus.
- Audit read-only `wpc`: 3 tabel weekly ada, migration tercatat, 0 baris data operasional.
- Cancel reason min 10 karakter — sudah diterapkan di backend & frontend.
- List page authorization — sudah benar (semua role terautentikasi bisa akses).

**Status:** Verification Complete — Ready for Approval

## Stage 4 — Production planning engine

Setelah data cycle time terisi, A-01 diselaraskan, dan A-08 dijawab:

1. Buat service engine murni di backend.
2. Tulis unit test lebih dulu untuk 28 kasus di `STAGE-1-BUSINESS-RULES.md`
   bagian 20.
3. Implementasi target normal `(M+60)/2`, target overtime `(R+50)/2`,
   subset-sum kanban utuh, load leveling, backlog.
4. Jalankan golden case tujuh contoh.
5. Jangan menghitung apa pun di React.

### Demo sample (selesai 2026-12-12 — bukan validasi bisnis)

Engine sudah ada; yang tertunda adalah keputusan bisnis dan data. Untuk melihat
algoritma bekerja tanpa menyentuh data produksi, tersedia demo terisolasi:

```powershell
cd backend
$env:WPC_STAGE4_DEMO = '1'
npm run demo:stage4   # http://127.0.0.1:4300
```

- Fixture: `backend/src/demo/stage4DemoFixture.ts` (5 cycle time `DEMO_ONLY`, satu file, ganti saat data nyata disetujui).
- Alokasi memakai `backend/src/lib/productionPlanningCore.ts` — modul murni yang sama dipakai service produksi.
- Tanpa database, tanpa auth, tanpa route produksi; draft hanya di memori.
- Dua bug alokasi pre-existing (per-line selalu 0; backlog berisi semua unit saat non-overload) sudah diperbaiki 2026-12-12 dengan regresi test; core demo dan produksi tetap satu modul yang sama.
- Audit semantik `plannedQtyPcs` selesai ([STAGE4-PLANNED-QTY-SEMANTICS.md](./STAGE4-PLANNED-QTY-SEMANTICS.md)): perbaikan dihentikan sebelum perubahan kode hingga definisi disetujui user.
- Status Stage 4 tetap **NO-GO operasional**; A-02/A-06/A-08 tetap menunggu keputusan.
- Detail: [STAGE4-DEMO-SAMPLE.md](./STAGE4-DEMO-SAMPLE.md).

### Integrasi UI produksi — Fase 1–7 SELESAI (2026-12-15)

Rancangan: [STAGE4-PRODUCTION-UI-INTEGRATION-PLAN.md](./STAGE4-PRODUCTION-UI-INTEGRATION-PLAN.md).
Laporan regresi akhir: [STAGE4-FINAL-REGRESSION-REPORT.md](./STAGE4-FINAL-REGRESSION-REPORT.md).

**Status per fase:**

| Fase | Status | Isi |
|---|---|---|
| 1. Tipe + API client | **SELESAI** | Tipe lengkap sesuai kontrak backend; `calculateWeeklyPlan()` preview-only |
| 2. Shell detail + tab Ringkasan | **SELESAI** | Route `/production/weekly-plan/:id`, aksi Detail, tab Ringkasan Kalkulasi |
| 3. Tab Alokasi Harian | **SELESAI** | Tabel per tanggal dan per line, invarian, state, responsive |
| 4. Tab Alokasi Part & Shift | **SELESAI** | Grup tanggal → part → shift, backlog terpisah, ringkasan, state |
| 5. Tab Data Tersimpan + persist | **SELESAI** | Helper `savedPlanView.ts`; persist tidak diaktifkan, button disabled + tooltip gate |
| 6. Tombol approval/release disabled | **SELESAI** | Helper `approvalReleaseView.ts`; tombol Setujui Overload & Rilis Produksi disabled + tooltip gate |
| 7. Uji lengkap + regresi | **SELESAI** | QA browser 181/181 (46+35+31+27+42), unit frontend 252/252, unit backend 280/280, typecheck + build lulus; role non-Admin dan rencana cancelled diuji |

**Verifikasi Fase 1–7 (2026-12-15):**

- QA browser headless Edge (CDP) + API mock: Fase 1–2 46/46, Fase 3 35/35,
  Fase 4 31/31, Fase 5 27/27, Fase 6–7 42/42. Total 181/181 check lulus,
  0 console error. Bukti, fixture, dan cara ulang:
  [docs/qa/stage4-phase1-2/README.md](../../bukti-qa/stage4-phase1-2/README.md).
- Frontend test 252/252 lulus. Typecheck dan build frontend lulus.
- Backend test 280/280 dan typecheck lulus. Backend/algoritma tidak diubah.
- Verifikasi integrasi persistence (2026-12-15) **lulus**: preflight
  `current_database()` = `wpc_test_20261212` di `127.0.0.1`, schema Stage 4
  lengkap (19 kolom, 2 migration selesai), `stage4Persist.test.ts` serial 5/5
  dan `stage4PersistHttp.test.ts` serial 10/10 (HTTP end-to-end, 409 via route
  asli), audit DB bersih. Rincian:
  [STAGE4-INTEGRATION-VERIFICATION.md](./STAGE4-INTEGRATION-VERIFICATION.md),
  [STAGE4-HTTP-E2E-VERIFICATION.md](./STAGE4-HTTP-E2E-VERIFICATION.md).
- Bug yang ditemukan audit Fase 7 dan sudah diperbaiki: nilai statistik tab
  Rilis yang dikarang dari field backlog, crash tab Persetujuan sebelum
  kalkulasi, route detail weekly plan yang tidak dijaga `RoleGuard` untuk
  non-Admin, dan typo "Terbalokasi"/"belum siapa operasional".

**Pending berikutnya:**

1. Menunggu keputusan bisnis user (A-08, A-02, A-06, Master Data cycle
   time, ShiftConfig, ProductionCalendar) untuk mengaktifkan Stage 4 operasional.
2. Persistence, approval, dan release tetap nonaktif (`STAGE4_PERSIST_ACTIVATED = false`);
   UI approval/release sudah terintegrasi API backend asli (2026-12-16) —
   [STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md](./STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md);
   migrasi produksi menunggu persetujuan eksplisit.
3. Collect workflow transition (Stage 7 roadmap) belum dimulai.
4. Uji HTTP 409 dan alur persist lewat route backend end-to-end **selesai** (2026-12-15): `stage4PersistHttp.test.ts` 10/10 di `wpc_test_20261212`, 409 diterima via request route asli. Rincian: [STAGE4-HTTP-E2E-VERIFICATION.md](./STAGE4-HTTP-E2E-VERIFICATION.md).

### Integrasi UI approval/release dengan API backend (2026-12-16)

UI Approval & Production Release dihubungkan ke endpoint backend asli
(`POST /api/weekly-plan/:id/approve` dan `/:id/release`). Gate
`STAGE4_PERSIST_ACTIVATED = false` tetap tertutup: tombol disabled, klik tidak
mengirim request HTTP, alasan disabled menyebut blocker bisnis (A-02/A-06/A-08,
migrasi menunggu persetujuan). Frontend test 268/268, typecheck + build lulus.
Detail: [STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md](./STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md).

### Konfigurasi kalender produksi (2026-12-15)

Rencana konfigurasi Stage 4 dieksekusi sebagian; laporan verifikasi:
[STAGE4-CALENDAR-READINESS-VERIFICATION.md](./STAGE4-CALENDAR-READINESS-VERIFICATION.md).

1. **Cycle time 5 part Assy terisi di produksi `wpc`, nilai PROVISIONAL**:
   5220AU50=57s, 5220BA42=62s, 75110B000P=68s, 75110C000P=74s, 75114W000P=81s.
   Verifikasi read-only 5/5 PASS, 0 extra part dengan cycleTime. Skrip:
   `backend/src/verify-cycle-times-readonly.mjs`.
2. **ProductionCalendar mendukung workingOverrides**: `PlanCalendar` interface,
   `collectDatesInPeriod()` (precedence override > holiday > workday >
   non-workday), dan `getCalendar()` di route weeklyPlan mengembalikan
   workingOverrides. Tidak ada migration.
3. **UI kalender `/settings/production-calendar` editable Admin**: bug logika
   terbalik dikoreksi, `toggleWorkingOverride()` dan `addWorkingOverride()`
   ditambahkan, tombol "Tambah working override" fungsional, DataTable dengan
   tombol hapus. Typecheck backend + frontend lulus.
   **Browser QA Kalender Produksi (2026-12-15)**: 10/10 skenario lulus
   (akses Admin, pembatasan non-Admin, toggle/tambah/hapus override, simpan/muat ulang,
   cuti bersama, prioritas tanggal, kalkulasi preview, responsive desktop/mobile),
   laporan di [STAGE4-CALENDAR-BROWSER-QA.md](./STAGE4-CALENDAR-BROWSER-QA.md).
4. **A-02 (buffer 4 jam), A-06 (offset tanggal), A-08 (efisiensi 85%) tetap
    menunggu keputusan bisnis.** Cycle time PROVISIONAL dipakai mentah tanpa
    faktor 85%. Gate `STAGE4_PERSIST_ACTIVATED = false` tetap. Tanpa commit/push.

### Prompt 2/2 — Weekly Plan, Cycle Time, Capacity (2026-12-17)

- Form create/edit memakai `FormDialog` existing dengan overlay native, posisi
  tengah, tombol Batal/Simpan sejajar, dan validasi lama tetap dipakai.
- API GET detail dan calculate mengirim Cycle Time live dari relasi
  `ProductionPart`; calculation service juga membaca relasi itu. Snapshot line
  lama tidak lagi ditampilkan seolah nilai kalkulasi terkini.
- Test HTTP isolated ditambahkan untuk PATCH Master Data, GET readback, dan
  calculation berikutnya. Belum dijalankan: DB preflight menolak karena
  `WPC_TEST_DB` tidak diset.
- Jika kapasitas kedua shift nol, demand masuk backlog seluruhnya, alokasi shift
  nol, `overloadMinutes=0`, status `NO_ACTIVE_SHIFT`. Warning penyebab sama
  dideduplikasi. ShiftConfig tetap blocker readiness.
- Readiness UI membedakan cycle time missing/provisional, ShiftConfig invalid,
  kalender fallback, dan master data umum.
- Verifier tunggal menerima hanya URL eksplisit localhost ke `wpc_test_*`,
  schema `public`; tidak punya expected hard-coded dan tidak auto-run.
- Invalid verifier scripts dihapus setelah pencarian dependency. Referensi
  tersisa hanya catatan historis, bukan caller/runtime dependency.
- Actual `5220BA42` belum diverifikasi melalui API produksi karena akses
  produksi dilarang dalam sesi ini. Nilai Cycle Time tidak diubah.
- Backend unit 314/314, frontend 269/269, typecheck/build backend/frontend PASS.
- Stage 4 tetap NO-GO: konfirmasi final CT, operatorCount/config shift, kalender,
  migrasi produksi, dan flag aktivasi tetap blocker terpisah.

### Audit integrasi konfigurasi sumber (2026-12-15)

Audit source-of-truth untuk Stage 4:

1. **Production Calendar** — `calculatePlanProduction()` menggunakan hardcoded
   `workdays: [1,2,3,4,5,6]` dan `holidays: []` (lines 126-128). Tidak memanggil
   `loadProductionCalendar()`. Impact: working overrides tidak dipakai, kalender
   yang dikonfigurasi di UI tidak berpengaruh pada hasil planning.
2. **Shift Capacity** — `SHIFT_CAPACITY_S1/S2` dihardcode (480/200/680, 420/150/570).
   Tidak dibaca dari `ShiftConfig.workHours` atau `maxOvertimeMinutes`. Impact:
   perubahan jam kerja/operator tidak tercermin perencanaan.
3. **Active Shift** — `getActiveShift()` mengembalikan `{s1Active: true, s2Active: true}`
   selalu. Tidak membaca `ShiftConfig.active`. Impact: tidak ada cara menonaktifkan
   satu shift.
4. **Operational Ready** — hanya mengecek `masterDataIssues`. Tidak mengecek
   apakah kalender/shift sudah dikonfigurasi. Laporan lengkap:
   [STAGE4-CONFIGURATION-INTEGRATION-AUDIT.md](./STAGE4-CONFIGURATION-INTEGRATION-AUDIT.md).

**Temuan utama:** Semua perhitungan kapasitas (kalender, shift, overtime) tidak
menggunakan database sumber kebenaran. Perbaikan diperlukan sebelum Stage 4
bisa operasional.

Catatan retensi: tab Data Tersimpan sudah berisi data persisted nyata; tidak ada
aksi persist, approval, atau release yang aktif.

## Stage 6–7 — Release dan transisi

Rancangan tabel, idempotensi, feature flag, dan rekonsiliasi revisi ada di
`STAGE-1-BUSINESS-RULES.md` bagian 14–15. Migration hanya setelah rancangan
disetujui dan database uji tersedia.

## Approval & Release backend (2026-12-16)

Bug backend Stage 4 sudah diperbaiki dan diuji di `wpc_test_20261212`:

1. **Approve** memuat relasi `part`, sehingga pembacaan `cycleTime` tidak lagi
   `TypeError`. Shift readiness memakai alias `S1`/`Shift 1` dan `S2`/`Shift 2`;
   shift ambigu (`SHIFT_CONFIG_AMBIGUOUS`) atau tidak lengkap
   (`SHIFT_CONFIG_INCOMPLETE`) memblokir approval.
2. **Release** mengambil `type`/`process`/`packaging`/`cycleTime` dari
   `ProductionPart`, memakai row lock `SELECT ... FOR UPDATE`, dan menyimpan
   `releaseKey` per hari `${releaseBatch}:${day.id}` karena index `releaseKey`
   unik global.
3. **Idempotency:** replay `releaseKey` yang sama tidak membuat QueueItem baru.
   Key berbeda setelah plan dirilis ditolak HTTP 409 (rekonsiliasi A-09).
4. **Kontrak:** route menerima `releaseKey?`; `queuePrefix?` tetap sebagai alias.
   Tipe frontend `WeeklyPlanReleaseInput` sudah diperbarui.
5. **Test:** HTTP 21/21 lulus, persist HTTP 10/10, persist unit 5/5, backend unit
   280/280, frontend 268/268, typecheck dan build lulus. Kegagalan
   `verifyCycleTimes.test.ts` sudah diperbaiki pada ronde queue numbering; full DB
   suite kini 258/258.

Gate `STAGE4_PERSIST_ACTIVATED = false` tetap; tombol Save/Overwrite/Approval/
Release tetap disabled; `wpc` tidak disentuh; tanpa migration produksi, commit,
atau push. Laporan: [STAGE4-APPROVAL-RELEASE-VERIFICATION.md](./STAGE4-APPROVAL-RELEASE-VERIFICATION.md)
dan [STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md](./STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md).

## Queue numbering hardening (2026-12-16)

1. **Satu sumber nomor.** `allocateQueueNo(tx)` di `backend/src/lib/queue.ts`
   mengambil nomor dari sequence Postgres `QueueItem_no_seq`. Dipakai scan/collect
   dan production release; `count + 1` dan `MAX(no) + 1` tidak lagi jadi sumber
   nomor di jalur normal.
2. **Sifat nomor.** `nextval()` atomik, monoton, tidak pernah mundur: baris yang
   dihapus tidak membebaskan nomornya, dan dua transaksi paralel tidak mendapat
   nomor sama.
3. **Migration.** `20261216090000_queue_item_no_sequence` (additive: `CREATE
   SEQUENCE` + `setval` ke `MAX(no)+1`). Diterapkan hanya ke `wpc_test_20261212`;
   `wpc` belum.
4. **Tanpa unique index baru pada `no`.** Reorder/archive memadatkan nomor
   tampilan; identitas item tetap `id` dan `kanbanId`.
5. **Test.** `queueNumbering.test.ts` 12/12 (6 source-guard + 6 DB: delete, paralel, scan+release,
   multi-hari, retry idempoten); `verifyCycleTimes.test.ts` 2/2; full DB suite
   258/258 serial.
6. **Gap migration Stage 4 (sudah diperbaiki via reconciliation).** Migration
   `20261216150000_stage4_reconciliation` menambahkan 5 kolom approval + index
   `approvedById` + memperbaiki `backlogPcs` nullable. Database kosong dari
   migration repo kini menghasilkan schema Stage 4 lengkap.

### Langkah berikut

1. **Jangan deploy langsung.** Audit `wpc/public` menemukan 27/30 migration tercatat,
   tetapi kolom alokasi dan approval sudah ada. Ikuti prosedur baseline riwayat dan
   deploy sequence/rekonsiliasi dalam [rencana rekonsiliasi](./STAGE4-PRODUCTION-RECONCILIATION-PLAN.md)
   dan [runbook produksi](./STAGE4-PRODUCTION-DEPLOYMENT-RUNBOOK.md) hanya setelah
   persetujuan eksplisit.
2. Pertahankan `STAGE4_PERSIST_ACTIVATED = false`. S1 overtime 9 vs 200 menit,
   kedua `operatorCount=0`, dan kalender produksi belum dikonfigurasi.
3. Pertahankan `STAGE4_OPERATIONS_ENABLED` tidak aktif. Harness dan cleanup
   fixture sudah diverifikasi offline. Pada ronde PostgreSQL yang diotorisasi,
   sediakan env test, verifikasi preflight dan schema, lalu jalankan suite serial.
   Lihat [laporan safety harness](./STAGE4-TEST-HARNESS-SAFETY-REPORT.md) dan
   [status regresi PostgreSQL](./STAGE4-POSTGRESQL-APPROVAL-RELEASE-REPORT.md).
4. Sahkan lima cycle time provisional dan putuskan A-02, A-06, A-08. Validasi
   shift dan kalender Senin–Jumat yang disahkan sebelum persetujuan aktivasi terpisah.

## Perintah baseline

```powershell
cd backend
npm run typecheck
npm run build
npm test

cd ../frontend
npm run typecheck
npm run build
npm test
```

Jangan menjalankan test yang menulis ke schema `public`.
