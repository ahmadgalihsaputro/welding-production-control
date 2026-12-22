# Progress & Safety Status

## Pilot Weekly Schedule Assy — Robot G (2026-12-19)
- **Eksekusi remediasi 2026-12-20:** Task 0–8 selesai untuk cakupan uji terisolasi sesuai [rencana audit](docs/riwayat/rencana/2026-12-20-weekly-schedule-remediasi-audit.md). [Serah terima laptop kantor](NEXT-STEP.md#serah-terima-laptop-kantor--weekly-schedule-robot-g-2026-12-20) merangkum hasil dan langkah validasi salinan DB.
- **Rencana Tahap 1–5 terdokumentasi:** [Rencana dan pengujian pilot](docs/riwayat/rencana/2026-12-19-weekly-schedule-robot-g-pilot-tahap-1-5.md) memuat skenario tes, kriteria lulus, dan keputusan sebelum aktivasi. [Rincian teknis Tahap 1](docs/riwayat/rencana/2026-12-19-weekly-schedule-robot-g-pilot-tahap-1.md) tetap menjadi panduan UI.
- **Keputusan:** pilot Robot G memakai hasil rencana per tanggal/shift/PN dan kelayakan operator dari User Skill. Operator bisa berpindah line; penetapan kapasitas operator per line ditunda.
- **Audit lokal baca-saja:** kedua shift aktif, masing-masing 1 operator. Shift 1 lembur 150 menit; kalkulasi menandai perbedaan dengan angka 200. Kalender masih `default`; gate rilis nonaktif. Draft terbaru `WPP-261219-3OOQ` tidak memiliki PN berdemand dengan Cycle Time atau packaging kosong/tidak valid.
- **User Skill:** lima PN Assy Robot G aktif ditemukan; belum ada skill PN eksplisit dari akun operator Assy aktif untuk kelimanya. Tidak ada skill yang ditambahkan.
- **Tahap 1 UI selesai:** tab `Alokasi per Shift` memakai kartu shift; backlog hanya tampil jika positif. History, Riwayat Alokasi, dan gate Stage 4 tetap tersedia/tertutup.
- **Verifikasi Tahap 1:** tes fokus 75/75; frontend `npm test` 344/344; typecheck, build, dan `git diff --check` lulus. Browser fixture lokal: 320 px dan 375 px tanpa overflow halaman; desktop 1430 px tanpa overflow. Fixture 3/5 PN menampilkan dua baris backlog; fixture 33 line/330 PN menampilkan 330 PN dan 33 subtotal per shift; fixture historis menampilkan snapshot serta revisi 1. Topbar tetap `Robot H` saat rencana memakai `Robot G`.
- Browser memakai API stub lokal; saat emulasi viewport memuat ulang halaman, bootstrap GET yang lolos dari stub gagal pada proxy mati (`ECONNREFUSED 127.0.0.1:9`). Tidak ada backend/DB live yang dijangkau. Fixture mencatat hanya GET dan POST kalkulasi preview; tidak ada persist/approve/release. Master Data, stok, dan gate tidak diubah. Perubahan belum di-commit.
- **Review follow-up:** jam per PN menampilkan `—`; tabel terpisah menampilkan jam shift dan overload sekali per tanggal collect. Jumlah hari dan total overload juga dideduplikasi agar PN paralel tidak menggandakan nilai harian. Regresi membuktikan merah lalu hijau; test fokus 11/11 dan frontend `npm test` 344/344, typecheck/build lulus. Browser viewport tidak diulang setelah penambahan tabel; wrapper tabel baru dapat discroll dengan keyboard.
- **Task 1–3:** alokasi memakai Qty Collect per tanggal dan box utuh minimum; readiness bertipe dan lembur S1 ≤200 menit; aksi final atomik membuat antrean Robot G bertanggal/shift dengan guard skill dan waktu Jakarta.
- **Task 4 — scan/stok:** saat gate operasi aktif, scan Assy Robot G melakukan Store Out dan audit/event sekali tanpa membuat `QueueItem` atau event queue-created. Retry idempotent memakai event tersimpan. Tes DB menegaskan saldo 1000→980, satu ledger, satu event, nol antrean baru; jalur nonpilot tetap membuat antrean.
- **Gate akhir:** backend unit 381/381; frontend 372/372; backend/frontend typecheck dan build lulus. Isolated DB suite lulus 315/315, zero skips, setelah preflight tepat sasaran ke `wpc_test_20261220_remediation` / `public` / `127.0.0.1:5433`. `git diff --check` lulus.
- **Browser UAT penuh:** 1440×1000; before-shift 57/57 dan at-shift 15/15 (72 checks total). Admin, Leader, operator tanpa skill, dan operator berkualifikasi diuji. Bukti tersimpan di `docs/qa/weekly-schedule-uat-20261220/evidence.json` dan folder `screenshots/`.
- **Cetak dan rekonsiliasi:** rencana membuat 10 unit × 25 pcs. Satu cetak memberi satu Store In `+25`; satu pickup memberi satu ledger `−25` dengan referensi berbeda. Replay scan tidak menggandakan event/ledger; net stok `0`; fixture dibersihkan.
- **Kalender dan backlog:** browser membuktikan working override mengalahkan holiday; holiday biasa dilewati. Skenario demand tinggi menampilkan backlog terpisah. Riwayat snapshot tersimpan lolos pemeriksaan UI.
- **Review follow-up:** replay schedule kini tetap memakai `process`/`type` tersimpan setelah Master Data berubah. Regresi gagal sebelum fix, lalu suite fokus 47/47 dan DB penuh 315/315 lulus.
- **Batas cutover:** antrean lama, konflik antar-rencana, pekerjaan lewat shift, kalender resmi, dan User Skill tetap perlu keputusan operasional. Migrasi DB operasional dan aktivasi memerlukan persetujuan terpisah. Selama remediasi, DB live, Master Data, stok live, dan gate live tidak diubah.

## Finalisasi Browser UAT Weekly Schedule Tahap A — 2026-12-18
- **Tahap A implementation:** Weekly Schedule dan Qty Collect selesai untuk cakupan teruji; dukungan nyata 33 line/300+ PN belum terbukti.
- **Browser PASS:** picker dan filter 5 PN eligible, cari/empty state, pilihan satu/beberapa, input Qty Collect, blank vs `0`, paste TSV, keyboard Enter/Tab/Shift+Tab, filter/grid state, create draft, daftar/cari, detail Qty Collect, edit, dan readback database.
- **Pointer submit PASS:** Playwright Chromium melakukan mouse pointer click fisik pada tombol `Buat Rencana`. Tombol enabled; bounding box `(1057.42,816.41,147.58,42)`; hit-test mengenai tombol tanpa overlay. Pointer/click events `isTrusted=true`; handler mengirim POST `/api/weekly-plan`, HTTP 201. Draft tunggal `[UAT] Pointer Submit Verification` (`WPP-261218-3NPT`) terbaca di `wpc_test_20261212/public`, status draft, 1 PN × 4 hari, Qty Collect `2,2,2,2`. Tidak ada error console/page. Perbedaan sebelumnya terbatas pada interaksi DOMShell click; tidak ditemukan bug UI. Matcher URL ad hoc cocok prematur dengan `/new`; status PASS memakai trusted pointer event, HTTP 201, dan readback DB.
- **DB integration PASS (bukti terpisah):** `backend/tests/db/weeklyPlan.test.ts` menghasilkan 23/23 pass, 0 fail/skip, serial, dengan DB guard mengarah ke `wpc_test_20261212`. Skenario termasuk multi-line Assy fixture round-trip dan Robot G snapshot/edit; bukan pengujian seluruh Master Data aktual.
- **BLOCKED dataset:** UAT berisi 1 line Robot G, 31 PN snapshot dan 15 WorkArea; record lama `DBG4-MD` dipertahankan (32 `ProductionPart` total). Picker menemukan 5 PN eligible. Pagination picker/grid multi-halaman belum dapat diuji karena 5 kandidat. Browser `MASTER_DATA_MISSING` belum dapat diuji karena semua kandidat eligible memiliki Cycle Time. Edit historis Robot G belum dapat diuji karena tidak ada draft historis.
- **Belum terbukti:** dukungan nyata lintas 33 line/300+ PN. API/DB round-trip multi-line pada fixture lulus secara terpisah, tetapi tidak membuktikan populasi, performa, atau kapasitas nyata lintas line.
- **Stage 4:** calculate, persist, approval, dan release tidak dijalankan; gate tetap tertutup. Tidak ada perubahan Master Data, schema, migration, atau kode pada finalisasi ini.
- Bukti screenshot: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-browser-uat-tahap-a-20261218`; pointer report/screenshot: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-pointer-submit-20261218`. Regression suite tidak diulang karena tidak ada perubahan kode.
- **Status akhir:** Tahap A selesai untuk cakupan data tersedia; tiga batas pengujian tetap BLOCKED: pagination multi-halaman, `MASTER_DATA_MISSING` browser, dan edit draft historis Robot G.

## Finalisasi rekomendasi arsitektur multi-line — 2026-12-18
- Melengkapi `docs/superpowers/plans/2026-12-18-weekly-schedule-33-line-backend-expansion.md` dengan diagram relasi, matriks Assy/Sub_Assy/Child_Part/Press_Part/Bolt/Nut, opsi kapasitas A/B/C, tahap A–C, dan enam keputusan owner termasuk konflik dua WPP pada PN/tanggal sama. Ini rekomendasi, **belum** persetujuan implementasi.
- Mapping PN berasal dari `ProductionPart.partNumber` (unik) dan tuple `line,type,process`; WorkArea ber-unique tuple persis tanpa FK dari ProductionPart. Perbedaan case/ejaan, missing WorkArea, dan snapshot line vs Master Part live perlu ditolak/ditinjau, bukan ditautkan otomatis. WorkArea.users bukan roster kapasitas.
- Rekomendasi kapasitas: per-line S1/S2 (A) hanya dengan data alokasi resource resmi; pool global B tidak terbukti benar walau cocok engine sekarang. Pool resource C memerlukan model group. Tahap A draft tidak mengaktifkan Stage 4, Tahap B preview perlu guard/versi, Tahap C butuh qty shift tersimpan sebelum QueueItem rilis.
- Audit kode saja; **tanpa** akses DB produksi, perubahan source/Master Data/ShiftConfig, query, test baru, migration/DDL, Stage 4 activation, commit, atau push. Angka 33/300+ belum diukur di DB. Tes 326/326 backend dan 295/295 frontend adalah hasil checkpoint lama.

## Audit rencana ekspansi Weekly Schedule — 2026-12-18
- Audit kode terbatas pada Weekly Plan, kalkulasi, kanban, schema, Master Part/WorkArea, test terkait, dan pemanggil frontend. Rencana: `docs/superpowers/plans/2026-12-18-weekly-schedule-33-line-backend-expansion.md`.
- Konfirmasi: pembatas Assy Robot G ada pada `backend/src/lib/weeklyPlan.ts` dan dua jalur `backend/src/routes/weeklyPlan.ts`, serta picker frontend. WPP line unik per `(planId,partNumber)` dan menyimpan `line` dari `ProductionPart`.
- Belum terverifikasi: jumlah line/PN Master Data nyata, waktu transaksi 330 PN, dan hasil kalkulasi/persist lintas line. Kalkulasi sekarang menggabungkan semua line dalam kapasitas shift global; readiness multi-line harus tetap terblokir sampai aturan kapasitas jelas.
- Audit read-only berbasis kode. Tidak ada test baru, query DB, source edit, DB write, migrasi, Stage 4 activation, commit, atau push. Angka tes 326/326 backend dan 295/295 frontend berasal dari checkpoint sebelumnya.

## Weekly Schedule Workspace — 2026-12-18
- Daftar Weekly Plan kini menampilkan nomor WPP, periode collect, jumlah line/PN, demand, tanggal dibuat, status released/day-level, dan filter history cancelled. Pencarian WPP/notes/PN terjadi di database sebelum pagination.
- Qty Collect menyimpan semua baris di state meski difilter atau dipaginasi. Grid 40 baris/halaman punya grup line, input tetap blank/zero, bulk zero dengan konfirmasi, paste TSV validasi atomik dan pemetaan indeks sumber, Enter lintas halaman, Tab/Shift+Tab native.
- Detail memisahkan demand tersimpan dari kalkulasi preview; tab Backlog dan History memperlihatkan status serta metadata pembatalan. Gerbang `STAGE4_PERSIST_ACTIVATED` tetap `false`.
- Bukti terbaru: backend unit 326/326, frontend 295/295; kedua typecheck/build lulus. Warning Vite mixed static/dynamic import `weeklyPlanApi.ts` tetap ada.
- DB preflight gagal aman: `WPC_TEST_DB=1 wajib.`; DB tests tidak dijalankan. DOMShell `ECONNREFUSED`: tidak ada screenshot bernama atau UAT visual, mobile, 33-line/300-PN nyata.
- Eligibility backend tetap Robot G Assy aktif. Fixture 33-line/330-PN membuktikan perilaku helper frontend, bukan simpan multi-line. Tidak ada produksi write, migrasi, kalkulasi, persist, approval, release, commit, atau push.

## Test Results
- **Unit Tests (`npm run test`):** PASSED (All 311 backend unit tests passed successfully).
- **Type Check (`npm run typecheck`):** PASSED (Zero TypeScript errors).
- **DB Tests (`npm run test:db`):** PASSED (Latest full run: 259 tests, 0 failures, 0 skipped). Harness isolates to `wpc_test_20261212`.

### Production Calendar & Readiness Gate (2026-12-17)
- `production-calendar` remains the single AppSetting key. GET returns Monday–Friday fallback without writing; Admin PUT persists, and GET reads back the same value.
- Fixed generic `/:key` settings routes shadowing dedicated calendar GET/PUT endpoints.
- Admin calendar page supports workdays, holiday add/remove, collective-leave candidate add/remove, working override add/remove, and save. Saving unchanged default now creates the required AppSetting.
- Backend fallback, frontend weekly-plan preview, and Stage 4 allocation/load leveling use Monday–Friday default and configured holidays/overrides. Collective leave stays a candidate; working override wins over holiday.
- Scan target date uses the same loaded calendar and Asia/Jakarta clock; weekend targets advance to next working date.
- Stage 4 backlog remains attached to the plan day. Load leveling uses feasible dates already present; it does not invent post-period dates while A-06 is pending.
- Missing AppSetting adds `CALENDAR_SOURCE`; configured calendar still stays blocked by shift/business blockers. A-02/A-06/A-08 and `CYCLE_TIMES_PROVISIONAL` unchanged.
- Verification: backend 311/311 unit tests, frontend 268/268 tests, backend/frontend typecheck and builds pass. No DB test suite was run.

### PostgreSQL Regression Preflight (2026-12-17)
- Fixed `backend/package.json` script `test:db:preflight` to preload `tsx` and the existing `tests/helpers/bootstrap.ts`, matching `test:db`; bootstrap source was unchanged.
- Preflight PASS with explicit `WPC_TEST_DB=1` and test URL. Bootstrap set Prisma `DATABASE_URL` in the child process; guarded Prisma probe verified `current_database()=wpc_test_20261212`.
- DB regression PASS: 258 tests, 0 failures, 0 skipped, concurrency 1. No migration or DDL ran.
- Coverage: DB tests exercised Weekly Plan persistence, approval/release, backlog, and readiness gates. Backend unit tests exercised calendar API Admin PUT/GET, calendar rules/load leveling, backlog, and readiness.
- Non-DB regression PASS: backend unit 311/311; frontend 268/268; backend/frontend typecheck and build passed. Frontend build emitted an existing Vite dynamic-import chunking warning.

### Production Calendar PostgreSQL Integration (2026-12-17)
- Added `backend/tests/db/productionCalendarRoutes.test.ts` using `startTestServer`, real authentication, Prisma, and the existing bootstrap/guard. No mocks or in-memory AppSetting.
- Preflight PASS: `current_database()=wpc_test_20261212`.
- Focused serial DB run PASS: `productionCalendarRoutes.test.ts` plus `weeklyPlan.test.ts`, 16/16 tests, 0 failures, 0 skipped.
- Verified Admin PUT/GET round-trip, persisted JSON fields (`workdays`, `holidays`, `collectiveLeave`, `workingOverrides`) in PostgreSQL, non-Admin `403`, and default GET without auto-created row.
- The test snapshots/restores the exact prior AppSetting; absent prior row cleanup filters by exact key. User cleanup filters only generated IDs.
- Calendar/readiness unit tests PASS 20/20. Backend typecheck PASS. Full DB suite was not rerun.

### Full PostgreSQL Regression After Calendar Test (2026-12-17)
- Fresh `test:db:preflight` PASS with `WPC_TEST_DB=1`; `current_database()=wpc_test_20261212`. `backend/tests/helpers/bootstrap.ts` ran before Prisma import and enforced the test-only URL guard.
- `npm run test:db` PASS: **259/259**, 0 failures, 0 skipped, concurrency 1. Calendar PostgreSQL integration ran and passed.
- `npm run test` PASS: **311/311**. `npm run typecheck` PASS.
- Read-only post-suite check confirmed `wpc_test_20261212` and zero users matching the generated calendar-fixture prefix. The calendar setting row remains present.
- Test cleanup snapshots the original calendar JSON and `updatedAt`, restores via upsert, or deletes only `production-calendar` if initially absent. The pre-run row value was not independently recorded during this regression; restoration follows the test's cleanup path.
- No migration, DDL, manual cleanup, production access, commit, or push. Frontend tests/build not rerun because no frontend files changed.

### Decision Consolidation (2026-12-17)
- A-02: user memilih tahap awal **tanpa buffer 4 jam**; jangan tambah formula buffer. Mekanisme transaksi stok existing tetap sumber perilaku. Status dokumen: deferred/no-buffer awal.
- Cycle time 5 part (nilai awal, Admin-editable): 5220AU50=57, 5220BA42=62, 75110B000P=68, 75110C000P=74, 75114W000P=81 detik/pcs. Belum konfirmasi final bisnis; jangan hapus `CYCLE_TIMES_PROVISIONAL` tanpa persetujuan owner + update test.
- Kalender produksi: default Senin–Jumat; Admin edit/simpan/konfirmasi hari kerja/libur/override lewat AppSetting `production-calendar`.
- Shift target bisnis: S1 workHours 8 / overtime max 200; S2 workHours 7 / overtime max 150.
- Masih pending (keputusan user): A-06 offset tanggal produksi; A-08 efisiensi 85% (ideal vs efektif). Tidak ditanyakan ulang.
- Dampak `operationalReady`: tetap **false** setelah alignment ini. Blocker kode sekarang `A-06_PENDING`, `A-08_PENDING`, `CYCLE_TIMES_PROVISIONAL` (`backend/src/middleware/stage4Operations.ts`) plus blocker config/kalender/shift/env. A-02 no-buffer awal sudah selaras (bukan blocker). Tidak ada gate lain dipaksa dilepas.
- Config Admin yang masih perlu diisi di DB produksi (audit 2026-12-16, read-only): operatorCount S1/S2=0, S1 maxOvertime=9, production-calendar belum tersimpan, env `STAGE4_OPERATIONS_ENABLED` belum aktif.
- Test dijalankan: tidak ada (konsolidasi dokumen saja; tidak ada perubahan logic/gate).






### Final Regression & UAT Preparation (2026-12-17)
- DB preflight PASS: `wpc_test_20261212` (WPC_TEST_DB=1, test URL terisolasi, bootstrap sebelum Prisma). Full `npm run test:db` serial PASS: **260/260, 0 fail, 0 skip** (7 suites). Termasuk PASS: `productionCalendarRoutes.test.ts` dan `shiftConfigRoutes.test.ts`.
- Non-DB regression PASS: backend unit 313/313, backend typecheck/build PASS, frontend 268/268, frontend typecheck/build PASS. Frontend build warning existing only: Vite dynamic-import chunking `weeklyPlanApi.ts` (warning, bukan failure).
- Readiness aktual: business blocker kode = `CYCLE_TIMES_PROVISIONAL` saja (A-02/A-06/A-08 selaras). Runtime tetap bisa blocked oleh ShiftConfig invalid/missing, `CALENDAR_SOURCE` default (calendar belum tersimpan), master-data/NO_DAILY_ALLOCATIONS, dan env hard gate `STAGE4_OPERATIONS_ENABLED` belum aktif (423).
- Tidak ada migration/DDL/reset/truncate/cleanup manual/aktivasi Stage 4/akses DB produksi. UAT checklist didokumentasikan; tidak ada persist/approval/release DB produksi.
### ShiftConfig Admin Integration & Readiness Verification (2026-12-17)
- Audit UI/API (read-only dulu): `frontend/src/pages/master/ShiftsPage.tsx` sudah punya field work hours normal, max overtime (S1 max 200 / S2 max 150 di UI), operatorCount, simpan via `upsertShiftConfig`/`patchShiftConfig` + readback dari `useShiftConfig()`; `backend/src/routes/master.ts` sudah punya GET/POST/PATCH/DELETE `/shifts`, validasi Q-02 (S1 8/200, S2 7/150), operatorCount nonnegative int, jam scan fixed official windows. Tidak ada perubahan UI/API diperlukan.
- DB integration test baru: `backend/tests/db/shiftConfigRoutes.test.ts` (real JWT + HTTP + Prisma + PostgreSQL test `wpc_test_20261212`, serial). Bukti: GET menampilkan ShiftConfig tersimpan; Admin PATCH update operatorCount/workHours/maxOvertime (Q-02) dan GET readback sama; operator/non-Admin PATCH ditolak 403; operatorCount 0 tersimpan lalu `evaluateShiftConfig` memberi `SHIFT_CONFIG_INCOMPLETE`; nilai invalid (-1) ditolak 400/422.
- Readiness impact: config shift valid => tidak ada warning `SHIFT_CONFIG_*`/`NO_ACTIVE_SHIFT`; saat blocker lain masih ada (`CALENDAR_SOURCE` default + `CYCLE_TIMES_PROVISIONAL`), readiness tetap BLOCKED.
- Safety: snapshot ShiftConfig sebelum test, restore by id setelah test, cleanup hanya user fixture scope `SHIFT-HTTP-*`. Tidak menyentuh DB produksi; tidak ubah nilai produksi.
- Verifikasi: DB preflight PASS (`wpc_test_20261212`); shiftConfigRoutes DB test PASS (1/1); backend unit 313/313 PASS; backend typecheck PASS; backend build PASS. Frontend tests/typecheck/build tidak dijalankan (tidak ada perubahan frontend).
### A-06 / A-08 Initial Implementation (2026-12-17)
- A-06 accepted Opsi A: `productionDate = collectDate`, no offset. ProductionCalendar tetap sumber hari kerja/load leveling. Logic existing sudah sesuai; komentar diperbarui (`productionPlanningCore.ts`).
- A-08 accepted Opsi A: cycle time efektif; rumus `menit = (qty * cycleTimeSeconds) / 60` langsung. Tidak ada faktor 0.85 / double correction. Nilai awal 5 part tetap provisional/editable Admin. Komentar diperbarui (`kanbanAllocation.ts`).
- Gate: hapus hanya `A-06_PENDING` dan `A-08_PENDING` dari `backend/src/middleware/stage4Operations.ts`; `CYCLE_TIMES_PROVISIONAL` tetap. Tidak ubah stock/ledger/inventory/shift/calendar config.
- Tests updated: `stage4HardGate.test.ts`, `productionPlanningCore.test.ts` (assert A-06 no offset), `stage4Calendar.test.ts` (working-day production==collect). No 0.85 found in planning logic.
- Hasil: backend typecheck PASS; backend unit tests PASS (312/312); backend build PASS. DB tests tidak dijalankan (tidak perlu). Stage 4 tidak diaktifkan.
### A-06 / A-08 Impact Analysis (2026-12-17, no code/gate change)
- Read-only code trace: A-06 current = `productionDate == collectDate` (`backend/src/lib/productionPlanningCore.ts`), collect dates dari hari kerja (`backend/src/lib/weeklyPlan.ts`), release/persist/QueueItem kanban date pakai productionDate (`backend/src/services/productionPlanning.service.ts`). A-08 current = CT dipakai langsung (`pcs * cycleTimeSeconds`, `backend/src/lib/kanbanAllocation.ts` / `productionPlanningCore.ts`), tidak ada faktor 0.85.
- A-06 Opsi A: tetap sama. Opsi B (1 hari kerja sebelum collect) butuh previous-working-day + aturan boundary period + makna tanggal QueueItem/kanban; contoh: collect Senin 2026-12-29 (Mon-Fri, libur Jumat 2026-12-26) => produksi Kamis 2026-12-25.
- A-08 Opsi A: CT efektif langsung. Opsi B: CT ideal dikoreksi 85% => menit +17.65%, pcs -15%. CT awal 57/62/68/74/81 detik, S1 normal 480m: A 505/464/423/389/355 pcs, B 429/394/360/330/302 pcs. Contoh 400 pcs CT 68: A 453.33m (normal), B 533.33m (OT 53.33m).
- Rekomendasi teknis: A-06 default aman = Opsi A kecuali owner butuh slack; A-08 harus diputuskan eksplisit (efektif vs ideal) sebelum hapus provisional/ubah formula.
- Risiko tunda: tanggal antrean/release ambigu (A-06) dan beban/OT/backlog salah ~17.65% (A-08).
- Gate/logic tidak diubah: `A-06_PENDING`, `A-08_PENDING`, `CYCLE_TIMES_PROVISIONAL` tetap. Tidak ada test dijalankan (docs-only).
### Production Schema/Migration Audit (2026-12-17) — Blocked
- Checked approved-access guidance in the production runbook. It requires a managed production runner; none was available in this process.
- `DATABASE_URL` was unset. `.env` was not read. `psql` was unavailable.
- Stopped before any database query. No current production identity, migration history, schema, or sequence state was verified.
- The prior 2026-12-16 snapshot (27/30 migrations and `MAX(QueueItem.no)=5`) remains historical only.
- Read repository migration SQL and recorded its current filenames in `STAGE4-PRODUCTION-RECONCILIATION-PLAN.md`. No migration/DDL, sequence change, production write, commit, or push occurred.

### Managed Production Audit Package (2026-12-17) — Prepared, Not Run
- Added `STAGE4-PRODUCTION-READONLY-AUDIT.sql`, a `psql`-compatible read-only transaction with a fail-closed identity gate before catalog reads. It checks database, schema, read-only state, server address, port, and version against DBA-approved values.
- Added `STAGE4-PRODUCTION-READONLY-AUDIT.md` with managed-runner instructions, expected output structure, checksum manifest, and DBA approval checklist.
- SQL covers migration history/checksums, migration-derived schema columns, indexes/constraints, `QueueItem.no`, and sequence ownership/state without calling `nextval()`.
- No runner was available. No database connection or query was attempted; audit remains BLOCKED pending DBA-approved runner and server identity.

### Q-02 Validation Enforced (2026-12-17)
ShiftConfig create/update now validates Q-02 limits and is verified:
- Backend `backend/src/routes/master.ts`: `shiftQ02Refine` via `shiftBaseSchema.superRefine` (POST) and `shiftBaseSchema.partial().superRefine` (PATCH). S1: workHours=8, maxOvertime≤200. S2: workHours=7, maxOvertime≤150.
- Frontend `frontend/src/data/productionPlanning.ts`: `validateShiftConfigs` adds same Q-02 checks.
- Frontend `frontend/src/pages/master/ShiftsPage.tsx`: workHours input field added; maxOvertime input capped at 200 (S1) / 150 (S2).
- Verified: backend typecheck + build + 305 unit tests pass; frontend typecheck + build pass.

## Stage 4 Operational Readiness Audit (2026-12-16)
**Report:** `STAGE4-OPERATIONAL-READINESS-AUDIT.md`

### Production DB Status (Read-Only)
| Item | Status |
|------|--------|
| Migrations applied | 27/30 (3 pending, columns already exist) |
| ShiftConfig S1 | workHours=8, maxOvertime=9, operatorCount=0, active |
| ShiftConfig S2 | workHours=7, maxOvertime=150, operatorCount=0, active |
| production-calendar | NOT SET (0 rows) |
| Cycle times (5 parts) | ALL POPULATED (57, 62, 68, 74, 81 sec) |
| QueueItem max no | 5 (sequence not created) |
| STAGE4_OPERATIONS_ENABLED | Not set (hard gate → HTTP 423) |

### Active Blockers (6+)
1. `SHIFT_CONFIG_INCOMPLETE` S1 (operatorCount=0)
2. `SHIFT_CONFIG_INCOMPLETE` S2 (operatorCount=0)
3. `SHIFT_CONFIG_MISMATCH` S1 overtime 9 vs 200
4. `CALENDAR_SOURCE` default fallback
5. `A-02_PENDING`, `A-06_PENDING`, `A-08_PENDING` (business)
6. `CYCLE_TIMES_PROVISIONAL` (stale — data populated, code not updated)
7. `STAGE4_OPERATIONS_DISABLED` (env var)

### Classification
- **Code issues:** 0
- **Admin config:** 3 (ShiftConfig operatorCount/overtime, AppSetting calendar, env var)
- **Business decisions:** 4 (A-02, A-06, A-08, cycle time confirmation)
- **DB maintenance:** 2 (resolve 3 migrations, create sequence)

### Activation Gate
- Hard env gate: **BLOCKED** (423)
- Readiness gate: **BLOCKED** (blockers > 0)
- Preview: **ALLOWED**
- Persist/Approve/Release: **BLOCKED**

## Stage 4 Configuration Integration Audit Summary (Previous)
1. **ShiftConfig Integration:** Successfully loaded from DB, computes capacity from workHours, maxOvertimeMinutes, operatorCount.
2. **Production Calendar:** Loaded from AppSetting (production-calendar key), supports workdays, holidays, workingOverrides.
3. **Working Overrides & Collective Leave:** Fully respected.
4. **S1 Overtime Mismatch:** Correctly flagged as `SHIFT_CONFIG_MISMATCH` (DB 9 vs 200 min).
5. **Disabled Shifts:** Properly handled (zero capacity, no allocations).
6. **Operational Readiness:** `operationalReady` strictly blocks when mismatches, default calendar, or missing master data present.
7. **Scope Restrictions:** Persistence, approval, release disabled (`STAGE4_PERSIST_ACTIVATED = false`). No migrations or DB modifications executed. No changes pushed to remote.

## Stage 4 Approval & Release
- **Design:** Complete (`STAGE4-APPROVAL-RELEASE-BACKEND-DESIGN.md`)
- **Implementation:** Complete & verified (`STAGE4-APPROVAL-RELEASE-VERIFICATION.md`)
- **Approval Endpoint:** Admin only, validates draft, requires reason for overload, checks blockers
- **Release Endpoint:** Admin only, idempotent, releaseQty = plannedQtyPcs (backlog preserved per PQ-01 Opsi C)
- **Tests:** At implementation verification: 305 unit + 258 DB = 563 passing. Latest regression: 311 backend unit + 258 DB = 569 passing.

### Cycle Time mapping & allocation UI (2026-12-17)
- Master Cycle Time API maps `secondsPerPiece` directly to `ProductionPart.cycleTime`; `calculatePlanProduction()` loads `line.part.cycleTime`, and the core uses it for unit duration/minutes. No hard-coded Cycle Time fallback found in production calculation path.
- Existing HTTP PATCH → GET → calculate test uses `HTTP4` fixture, not actual `5220BA42`/`75110B000P`; DB test environment was unavailable, so no DB preflight/test or live API/DB read ran.
- Weekly Plan allocation and backlog tables now display Cycle Time from the same calculation response line used for the calculated minutes. Backlog explicitly shows no shift destination; calendar fallback says preview-only.
- Isolated unit fixture confirms 5220BA42 at 62s × 234 pcs = 241.8m, 5220AU50 at 57s, and 75110B000P at 68s without mapping swaps. User UI arithmetic implies 57s and 56s; actual live values remain unverified.
- Backend unit 316/316, frontend 270/270, both typechecks and builds PASS. Frontend build retains existing `weeklyPlanApi.ts` chunk warning. Zero-capacity backlog and valid-capacity behavior tests pass.
- No Cycle Time/config/calendar/production DB changes, migration/DDL, Stage 4 activation, commit, or push.

### Manual Stage 4 UAT checkpoint (2026-12-17)
- Status **BLOCKED / PENDING**: browser session/DOMShell executor unavailable to agent; no local UI/API live-data UAT was performed.
- Added user-fillable `docs/superpowers/weekly-production-planning/STAGE4-MANUAL-UAT-CHECKLIST.md`. All actual-value and result fields remain blank.
- Checklist requires exact Part Number readback (distinguishes `5220BA50` from `5220AU50`), Cycle Time-to-allocation/backlog comparison, read-only ShiftConfig/ProductionCalendar, existing Weekly Plan allocations, visual/responsive checks, findings, and optional screenshots.
- No app code, DB, config, or production data changed. No API mutation, migration/DDL, Stage 4 activation, commit, or push.

### WPC real-browser UI audit checkpoint (2026-12-17)
- **PARTIAL — authenticated Admin UI inspected; no confirmed UI defect.** DOMShell connected to the existing logged-in WPC tab.
- Inspected Weekly Plan detail/list/create modal, Cycle Time & Capacity, Shift & Working Hours, Assy/Sub Assy queues, Rencana Collect, and Hasil Produksi.
- Weekly Plan preview showed demand 775, allocation 0, backlog 775, with `SHIFT_CONFIG_INCOMPLETE`, `NO_ACTIVE_SHIFT`, and `CALENDAR_SOURCE`. These visible warnings match preview configuration; they do not establish a UI defect.
- Create modal showed `0 hari kerja` and an empty part table. Collect and Results screens briefly showed loading placeholders that resolved on later reads; no persistent loading defect was confirmed.
- Cycle Time figures need owner confirmation against approved values. Provisional values were not changed. Leader role remains unavailable/unverified.
- Screenshots saved outside repository: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-weekly-plan-before.png`, `wpc-create-modal-before.png`, and `wpc-assy-queue-before.png`.
- No application code, tests, fixtures, configuration, database, or operational data changed. No tests/builds run; no commit or push.
- Handoff: `docs/superpowers/handoffs/WPC-BROWSER-UI-AUDIT.md`. Further audit remains read-only until evidence supports a change.

### WPC real-browser UI audit continuation (2026-12-17)
- Read-only Admin inspection covered Inventory Overview, Stock Baseline, Production Buffer, Assy Store, Sub Assy Store, Mutasi Stok, Antrian Supplier, Profile, Application Preferences, Notifications, Barcode & Printing, and Backup & Maintenance.
- Inventory views showed empty/unavailable results or transient loading labels. Supplier queue resolved to 31 registered part numbers, one online scanner, and zero pending scans. Notifications showed one Assy low-stock item: 39 pcs vs safety stock 47.
- Preferences and profile inputs remained untouched. Printer page showed one online Epson L360 and 26 Kanban configurations. Backup history showed no files; no print, backup, cleanup, or save action ran.
- Reports, Master Data, and User Management buttons stayed `aria-expanded="false"` after clicks. Treat as candidate; handlers were not traced and no defect is confirmed.
- Direct route checks reached five Reports pages, User List, Roles & Permissions, Device Management, and Master Model, Part Number, and BOM. Sparse AX trees on some routes resolved after waiting.
- `/master/machines` did not render its heading. `/master/stock-policy` opened a Chrome error page; later Master routes could not be checked in that tab. Master Location, Kanban Configuration, and Work Area remain uninspected.
- Responsive checks and screenshots for continuation pages remain outstanding.
- Separate `/login` tab redirected to `/` under existing Admin authentication. Admin session stayed active; Leader account/session remains unavailable.
- No code/API/database/config/operational mutation, tests/builds, commit, or push. No new screenshots saved during continuation.
- Detailed evidence and next steps: `docs/superpowers/handoffs/WPC-BROWSER-UI-AUDIT.md`.

### Weekly Schedule audit continuation (2026-12-17)
- Read-only transaction on `wpc/public`: `5220BA42` cycleTime=57s, packaging=39; `75110B000P` cycleTime=56s, packaging=25. Values differ from historical provisional records; no master data changed.
- Draft `WPP-261217-8R8C`: 775 pcs of `75110C000P`, live cycleTime=57s, split 194/194/194/193 across Dec 21–24. Allocation columns remain unset.
- Shift 1 and Shift 2 each have `operatorCount=0`; `production-calendar` AppSetting is absent. Preview's zero allocation/full backlog is consistent with zero capacity; no code defect confirmed.
- Calculation endpoint defaults to preview; persistence requires explicit query flags. No calculate, persist, approval, release, or other mutation was triggered.
- Browser check blocked: `127.0.0.1:5173` refused connection. Existing `localhost:5174` tab was not treated as configured active frontend.
- Backend unit 316/316 and frontend tests 270/270 pass; both typechecks pass. DB integration tests and builds not run.
- No application code changed. Browser verification awaits active frontend; operational readiness awaits actual operator counts, saved calendar, and owner confirmation. Details: `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-AUDIT.md`.

### Weekly Schedule Browser/API Verification (2026-12-17)
- Used authenticated Admin UI at `http://localhost:5174/production/weekly-plan`, the port specified for this audit. The prior `5173` refusal is historical and superseded.
- Create form displayed `0 hari kerja` and no parts while dates were blank. Draft detail `WPP-261217-8R8C` showed 1 part, 775 pcs, 4 workdays, and “Belum dihitung”.
- Read-only GET `/api/master/cycle-time`: `5220BA42=57s`, `75110B000P=56s`, `75110C000P=57s`. Detail’s stored/displayed `75110C000P` cycle time is 57s, matching live Master Data.
- Read-only GET `/api/master/shifts`: Shift 1 and Shift 2 active, `operatorCount=0`; max overtime values are 200 and 150 minutes. GET `/api/settings/production-calendar` returned Monday–Friday default, no holidays, `source=default`.
- Existing collect quantities remain 194/194/194/193 (775 total). Allocation and shift fields are null; no calculation was triggered. Therefore calculated allocation/backlog and calculation-based readiness warnings were not verified.
- No confirmed visual or functional UI defect. No application code changed. Screenshots were captured in DOMShell output; no named image files were saved.
- No POST/PUT/PATCH/DELETE, direct DB access, save, calculation/persistence, approval, release, test/build, commit, or push.

### Weekly Schedule Preview Verification (2026-12-17)
- Authenticated Admin ran `Hitung (Preview)` for existing draft `WPP-261217-8R8C` at `http://localhost:5174`; preview used default non-persistent behavior.
- Preview result: demand 775 pcs, allocated 0, backlog 775, S1/S2 0, overtime/spare/overload 0. Both displayed invariants passed.
- `75110C000P` uses 57 sec/pc. Demand split 194/194/194/193 yields 184.30/184.30/184.30/183.35 minutes, 736.25 minutes total.
- Daily and part/shift tabs show all demand in backlog, no shift allocation, and one partial kanban per date.
- Readiness remains blocked: provisional Cycle Time awaits owner confirmation; both shifts are active but `operatorCount=0`; calendar is fallback. Warnings are `SHIFT_CONFIG_INCOMPLETE` (S1/S2), `NO_ACTIVE_SHIFT`, and `CALENDAR_SOURCE`.
- Data Tersimpan tab reports no saved allocation; preview is explicitly unsaved. Post-preview screenshot captured in DOMShell output, not saved as a named image.
- No calculation or UI defect confirmed. No data/config/code change, persist, approval, release, test/build, commit, or push.
- Remaining actions: Admin configures actual operator counts and saves approved calendar; owner confirms Cycle Time. Stage 4 remains blocked.

### Weekly Plan Qty Collect UX (2026-12-17)
- Extended existing Weekly Plan with complete date-specific quantities, explicit-zero handling, safe date reconciliation, searchable/grouped/bulk/paginated part selection, keyboard navigation, rectangular Excel paste, active/history listing, released-day badge, optional Draft cancellation reason, and two-decimal hour displays.
- Existing `WeeklyProductionPlanDay`, legacy weekly-total API payloads, authorization, business decisions, Cycle Time seconds, readiness logic, and Stage 4 activation gate remain unchanged.
- Backend unit tests **323/323**; frontend tests **286/286**; backend/frontend typechecks and builds passed. Frontend build retains a mixed static/dynamic import warning for `weeklyPlanApi.ts`.
- Guarded DB preflight stopped before connection because `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL` are unset. DB tests were not run.
- Read-only `GET /api/health` returned 200. Read-only `GET /api/weekly-plan` returned 401 without authentication. Frontend `http://127.0.0.1:5173/` refused connection.
- DOMShell could not inspect the UI: its origin allow-list rejected `chatgpt.com` and allows only `localhost`/`127.0.0.1`. No screenshots, visual evidence, responsive viewport checks, or authenticated API data were captured.
- No database write, API mutation, migration/DDL, Stage 4 activation, commit, or push. Browser verification remains outstanding; see `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.

### Weekly Plan Qty Collect sticky-grid follow-up (2026-12-17)
- Added bounded vertical/horizontal scrolling, sticky date headers, sticky Part Number row headers, and a sticky corner header to the Qty Collect grid.
- Added a regression assertion covering the scroll bounds and sticky date headers.
- Fresh frontend test run: **287/287 passed**. Frontend typecheck passed. Production build passed with the existing mixed static/dynamic `weeklyPlanApi.ts` import warning.
- PostgreSQL tests were not run. Browser retry at `http://localhost:5174/production/weekly-plan` was blocked by DOMShell origin validation: `chatgpt.com` is not allowed; only `localhost` and `127.0.0.1` are allowed.
- Browser layout, responsiveness, authenticated data, large-catalog behavior, and end-to-end interactions remain unverified.
- No database/API mutation, save, calculation, persistence, approval, release, migration/DDL, Stage 4 activation, commit, or push occurred.
- Handoff: `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.

### Weekly Preview Shift/Box Update (2026-12-18)
- Implemented fixed-date allocation, capacity-bound indivisible Kanban, weekly shift PCS balancing, full-box default, and calculation-scoped partial-box opt-in.
- Source of truth: current Master Part packaging and current Master Data Cycle Time. Missing or invalid inputs remain `MASTER_DATA_MISSING`; demand stays in backlog.
- Removed only `CYCLE_TIMES_PROVISIONAL`; explicit Stage 4 operations-disabled blocker remains. No schema changes or operational writes.
- Added per-line full/partial counts and responsive summary cards: 3 desktop, 2 tablet, 1 mobile columns.
- Prior baseline: 168 demand, 168 S1, 0 S2, 0 backlog; daily invariant failed after moving 13 PCS across dates. Unit regressions now verify date conservation and 50:50 weekly balance where feasible.
- Backend unit tests 334/334; frontend tests 298/298; both builds and frontend typecheck passed. Guarded UAT weekly-plan DB tests 23/23 passed on `wpc_test_20261212/public`. Read-only Master Data report confirmed CT 57, 57, 56, 57, 58 seconds and packaging 39, 39, 25, 25, 35.
- Live browser verification remains blocked: frontend `http://127.0.0.1:5173/` refused connection. No after-preview screenshot or live allocation counts. No plan persisted, approved, or released.

## Penataan struktur — 22 Desember 2026

- Dokumen, bukti QA, workbook Robot G, dan skrip yang lulus pemeriksaan dipindah sesuai [peta perpindahan file](docs/arsitektur/peta-perpindahan-file.md).
- Pemeriksaan lokal menjaga baseline 434/434 unit test backend, 391/391 tes frontend, dan susunan 68 file hasil build backend.
- Skrip yang terganjal pemeriksaan tipe atau impor relatif tetap di lokasi asal; kode aplikasi dan data tidak berubah.
