# Stage 4 — Laporan Regresi Akhir (Fase 7, UI Integrasi)

Tanggal: 2026-12-15
Lingkup: regresi akhir Fase 1–7 integrasi UI Weekly Production Plan.
Sifat: laporan baca-saja atas hasil uji; tanpa commit dan tanpa push.
Status Stage 4 tetap **NO-GO operasional** (lihat bagian Verdict).

## 1. Ringkasan eksekusi

| Area | Hasil |
|---|---|
| Frontend unit test | 252/252 lulus |
| Backend unit test | 280/280 lulus |
| Frontend typecheck | lulus |
| Backend typecheck | lulus |
| Frontend build | lulus |
| Browser QA (mock API) | 181/181 check lulus, 0 console error |
| DB test | tidak dijalankan (env test DB tidak diset; preflight menolak) |
| Database produksi `wpc` | tidak disentuh |
| Backend/algoritma/schema/migration/`.env` | tidak diubah |

QA dijalankan dengan konfigurasi yang sudah ada: mock API port 4400, Vite port
5174, Edge headless CDP port 9333.

## 2. Hasil QA browser per fase

| Driver | Check | Hasil | Catatan |
|---|---|---|---|
| `qaDriver.mjs` (Fase 1–2) | 46 | 46/46 | Driver diperbarui: 6 tab, teks tab nyata, spinner deterministik |
| `qaDriverPhase3.mjs` | 35 | 35/35 | Loading state dicek sebelum screenshot |
| `qaDriverPhase4.mjs` | 31 | 31/31 | Loading state dicek sebelum screenshot |
| `qaDriverPhase5.mjs` | 27 | 27/27 | Menunggu badge "Alokasi tersimpan" |
| `qaDriverPhase6.mjs` (Fase 6–7) | 42 | 42/42 | Cakupan baru: pre-kalkulasi, nilai nyata, cancelled, non-Admin, gate jaringan |
| **Total** | **181** | **181/181** | 0 console error |

Cakupan baru Fase 6–7:

- Tab Persetujuan & Rilis dibuka sebelum kalkulasi: state "Belum dihitung", tanpa crash.
- Nilai statistik dari API: Total Demand 2.500, Terallokasi 1.950, Backlog 550,
  Overload 550 menit, Hari Overload 1, Total Backlog 550.
- Tombol Setujui Overload dan Rilis Produksi disabled dengan tooltip alasan.
- Rencana `cancelled` (fixture baru `plan-cancelled`): badge "Dibatalkan", tanpa
  tombol Hitung, tab aksi menampilkan state kosong.
- Login non-Admin (`qa.leader`): halaman "Akses dibatasi", tanpa tombol
  Hitung/Setujui/Rilis.
- Gate jaringan: tidak ada request `persist=1`, `persistOverwrite=1`, approval,
  atau release; semua request calculate adalah preview-only (POST tanpa flag).
- Regresi Fase 1–5 dijalankan ulang pada sesi yang sama.

`ERR_ABORTED Fetch` di file hasil QA berasal dari navigasi yang membatalkan
request yang sedang berjalan, bukan kegagalan API. Tidak ada console error.

## 3. Invarian dan aturan yang diverifikasi

| Aturan | Hasil | Bukti |
|---|---|---|
| `plannedQtyPcs = S1 + S2` | lulus | QA Fase 1–4, unit test core/regresi |
| `allocated + backlog = demand` | lulus | QA Fase 1–4, unit test |
| Backlog bukan spare capacity | lulus | fixture memisahkan backlog 550 pcs vs spare 2.320 menit; label tab terpisah |
| Tanggal produksi dan tanggal collect terpisah | lulus | QA Fase 1–4, label eksplisit |
| Preview bukan data tersimpan | lulus | callout preview + tab Data Tersimpan hanya membaca field persisted |
| Simpan/Timpa disabled | lulus | `STAGE4_PERSIST_ACTIVATED = false`, tombol disabled + tooltip |
| Approval/release disabled | lulus | tombol disabled + tooltip, tanpa endpoint |
| Tidak ada request persist/overwrite/approval/release | lulus | `Network.requestWillBeSent` di driver Fase 6–7 |
| Non-Admin tanpa aksi Admin | lulus | RoleGuard + browser test `qa.leader` |
| Rencana cancelled menampilkan status nyata | lulus | fixture `plan-cancelled`, badge "Dibatalkan" |
| Tidak ada nilai/status karangan | lulus setelah perbaikan | statistik tab Rilis kini dari `getReleaseInfo()` |

## 4. Defect yang ditemukan audit Fase 7 dan diperbaiki

1. **Statistik tab Rilis salah (bug nilai).**
   `Total Demand (pcs)` dihitung `totalBacklogMinutes + totalBacklogPcs` (campur
   satuan; tampil 1.100) dan `Terbalokasi (pcs)` memakai `totalBacklogPcs`
   (550), padahal alokasi nyata 1.950. Overload memakai backlog minutes.
   Perbaikan: `getReleaseInfo()` menjumlah baris alokasi dan join demand lewat
   `planDayDemand`; tab memakai nilai itu.
2. **Crash tab Persetujuan sebelum kalkulasi.**
   `getApprovalReleaseDisabledReasons(result || {} as ...)` membuat
   `hasOverload({})` mengakses `weeklySummary` yang tidak ada.
   Perbaikan: helper null-safe, halaman meneruskan `result` apa adanya, dan
   render memakai state "Belum dihitung".
3. **Sub-route Admin tanpa guard role.**
   `rolesForPath('/production/weekly-plan/:id')` tidak menemukan leaf menu dan
   jatuh ke `ALL_ROLES`, sehingga role non-Admin bisa membuka URL detail/edit.
   Perbaikan: `access.ts` mewarisi role menu induk untuk sub-route.
4. **Typo UI.** "Terbalokasi" menjadi "Terallokasi"; "Stage 4 belum siapa
   operasional" menjadi "belum siap operasional".

## 5. File yang berubah (belum di-commit)

Frontend:

- `frontend/src/pages/production/WeeklyPlanDetailPage.tsx` — statistik tab
  Rilis dari `getReleaseInfo`, null-safe approval, typo.
- `frontend/src/lib/approvalReleaseView.ts` — join demand via `planDayDemand`,
  null-safe `hasOverload`/`isOperationallyReady`.
- `frontend/src/config/access.ts` — role sub-route mewarisi menu induk.
- `frontend/tests/weeklyPlanStage4Phase6.test.ts` — nilai nyata, edge case
  demand tanpa collect date, guard role.

QA (artefak, bukan aplikasi):

- `docs/qa/stage4-phase1-2/mockApi.mjs` — delay kalkulasi deterministik,
  fixture `plan-cancelled`, login `qa.leader`.
- `docs/qa/stage4-phase1-2/qaDriver.mjs`, `qaDriverPhase3.mjs`,
  `qaDriverPhase4.mjs`, `qaDriverPhase5.mjs`, `qaDriverPhase6.mjs`.
- `docs/qa/stage4-phase1-2/screenshots/*` — screenshot dan `qa-result*.json`
  hasil eksekusi ulang.
- `docs/qa/stage4-phase1-2/README.md` — fixture, skenario Fase 6–7, temuan.
- `.gitignore` — tambah `docs/qa/**/edge-profile/`.

Dokumen:

- `docs/superpowers/weekly-production-planning/PROGRESS.md`
- `docs/superpowers/weekly-production-planning/NEXT-STEP.md`
- `docs/superpowers/weekly-production-planning/STAGE4-PRODUCTION-UI-INTEGRATION-PLAN.md`
- `docs/superpowers/weekly-production-planning/STAGE4-FINAL-REGRESSION-REPORT.md` (dokumen ini)

Tidak berubah: backend, algoritma Stage 4, schema, migration, `.env`,
keputusan bisnis A-02/A-06/A-08, Master Data, kalender, dan data produksi.
Commit `e0d78c9` tidak diubah.

## 6. Activation gate

- `STAGE4_PERSIST_ACTIVATED = false` di `WeeklyPlanDetailPage.tsx`.
- `handlePersist` berhenti lebih awal saat gate false.
- Tombol Simpan/Timpa, Setujui Overload, dan Rilis Produksi disabled dengan
  tooltip.
- Endpoint approval/release belum ada di backend.
- Migration Stage 4 belum diterapkan ke `wpc`.
- QA membuktikan tidak ada request persist/overwrite/approval/release dari UI.

## 7. Audit database

- QA browser memakai API mock; tidak ada koneksi database.
- Backend dev port 4000 tidak dijalankan.
- Preflight DB test dijalankan: `WPC_TEST_DB=(tidak diset)`,
  `WPC_TEST_DATABASE_URL` tidak diset, guard menolak. Karena itu suite DB tidak
  dijalankan dan tidak ada reset/seed/truncate/drop.
- Tidak ada operasi tulis ke `wpc` selama sesi ini.

## 8. Risiko dan batasan yang tersisa

1. Kalkulasi tetap memakai `productionDate = collectDate` (A-06 belum diputuskan).
2. Cycle time belum memasukkan efisiensi 85% (A-08 belum diputuskan); 5 part
   Assy masih `NULL`.
3. Buffer 4 jam dan pengurangan stok belum diterapkan (A-02 belum diputuskan).
4. Shift dan kalender masih hard-code; `ProductionCalendar` belum ada.
5. Approval overload dan release produksi belum punya endpoint/kolom.
6. Verifikasi UI memakai mock, bukan backend asli; kontrak mengikuti
   `backend/src/routes/weeklyPlan.ts`.
7. `qa-result*.json` memuat `ERR_ABORTED` dari navigasi; bukan kegagalan API,
   tetapi metrik ini tidak bisa dipakai sebagai bukti nol kegagalan jaringan.
8. Perubahan Fase 6–7 masih belum di-commit; commit `e0d78c9` hanya mencakup
   Fase 3–5.

## 9. Verdict terpisah

| Area | Verdict | Alasan |
|---|---|---|
| UI Stage 4 (Fase 1–7) | **Siap untuk review pengguna** | 181/181 QA, 252/252 unit, invarian tampil benar, gate nonaktif, akses role diperbaiki |
| Backend kalkulasi & persistence | **Tidak berubah, belum GO** | Unit 280/280 lulus, tetapi aturan bisnis A-02/A-06/A-08 belum final dan migration produksi belum diterapkan |
| Master Data & konfigurasi | **Belum siap** | 5 part cycle time `NULL`, ShiftConfig/ProductionCalendar belum resmi |
| Business | **NO-GO** | Keputusan A-02/A-06/A-08 dan MD/CFG masih terbuka |
| Operasional produksi | **NO-GO** | Persistence, approval, release, dan migration produksi belum diaktifkan |

Kesimpulan: UI Stage 4 selesai dan terverifikasi sebagai lapisan tampilan,
tetapi Stage 4 **belum layak produksi**. Kelulusan test tidak mengubah status
NO-GO operasional.

## 10. Langkah yang tidak dilakukan

- Tidak commit dan tidak push.
- Tidak mengubah algoritma, backend, schema, migration, `.env`, Master Data,
  kalender, atau data produksi.
- Tidak menjalankan suite DB.
- Tidak mengaktifkan persist, overwrite, approval, atau release.
- Tidak menghapus artefak QA.

## Addendum — Prompt 2/2 (2026-12-17)

### Perubahan dan akar masalah

- Form Weekly Plan sebelumnya dirender sebagai halaman biasa; transisi route dan
  state loading memberi kesan flash, bukan dialog modal. Form create/edit kini
  memakai `FormDialog` existing, dengan overlay, posisi tengah, dan actions
  sejajar. Validasi dan handler simpan tidak berubah.
- Weekly Plan menyimpan snapshot Cycle Time saat dibuat, tetapi kalkulasi sudah
  membaca relasi `ProductionPart`. GET detail dan calculate kini menampilkan
  nilai relasi terkini agar UI tidak menyamakan snapshot lama dengan input engine.
- Regression HTTP ditambahkan: update cycle time via Master Data API, baca ulang
  API, GET detail, lalu hitung ulang dan cek CT serta total menit. Test memakai
  database terisolasi; belum dijalankan karena preflight menolak `WPC_TEST_DB`
  yang tidak diset.
- Pada kapasitas nol, algoritma lama dapat memanggil kondisi overload berdasar
  demand meski kapasitas tidak ada. Kini semua demand menjadi backlog, alokasi
  shift kosong, status `NO_ACTIVE_SHIFT`, dan overload nol. Warning dengan kode
  `NO_ACTIVE_SHIFT` hanya tampil sekali per alokasi.
- Readiness UI kini menampilkan kategori blocker aktual; provisional tidak
  memerintahkan Admin mengisi ulang Cycle Time.
- Verifier tunggal memakai `ProductionPart`, tanpa nilai expected, dan menolak
  jalan tanpa explicit localhost `wpc_test_*` URL serta schema `public`.
  Verifier duplikat/salah model dihapus setelah pencarian caller; temuan hanya
  menemukan catatan historis, bukan dependency aktif.

### Cycle Time `5220BA42`

Kode aliran Master Data → API → ProductionPart → Weekly Plan → engine sudah
memetakan berdasarkan `partNumber` dan kalkulasi membaca Cycle Time live.
Sesi ini tidak mengakses API/database produksi. Karena itu nilai aktual 57 atau
62 detik belum diverifikasi; tidak ada koreksi database. Admin perlu memeriksa
nilai melalui Master Data UI/API. Jika terbaca 57, koreksi manual hanya melalui
UI Admin setelah konfirmasi owner.

### Verifikasi

- Backend unit: 314/314 lulus.
- Frontend tests: 269/269 lulus.
- Backend/frontend typecheck dan build lulus.
- DB preflight ditolak sebelum koneksi karena `WPC_TEST_DB` tidak diset. Test
  HTTP Master Data → kalkulasi yang baru ditambahkan belum diverifikasi runtime.
- Tidak ada migration/DDL, akses atau perubahan DB produksi, perubahan config
  produksi, aktivasi Stage 4, commit, atau push.

### Blocker tetap

Cycle Time provisional perlu konfirmasi owner; ShiftConfig produksi perlu
operatorCount aktual dan konfigurasi sah; kalender perlu disimpan Admin; audit
migrasi/aktivasi Stage 4 tetap terpisah. Stage 4 tetap **NO-GO operasional**.


## 11. Addendum ? ShiftConfig Admin Integration (2026-12-17)

### UI/API audit
- `frontend/src/pages/master/ShiftsPage.tsx`: sudah ada field jam kerja normal, batas lembur (S1<=200, S2<=150), operatorCount, aktif/nonaktif, simpan + readback. Tidak perlu halaman baru / tidak ada perubahan UI.
- `backend/src/routes/master.ts`: GET/POST/PATCH/DELETE `/api/master/shifts` aktif; validasi Q-02 (S1 8 jam/200 menit, S2 7 jam/150 menit), operatorCount integer >=0, maxOvertime >=0; jam scan tetap official window. Tidak ada perubahan API.

### DB integration test (PostgreSQL test nyata)
- DB: `wpc_test_20261212` (preflight PASS). Tidak ada akses DB produksi.
- Test baru: `backend/tests/db/shiftConfigRoutes.test.ts` (real JWT + HTTP app + Prisma, serial).
- Dibuktikan: GET menampilkan ShiftConfig tersimpan; Admin PATCH update operatorCount (7) lalu workHours/maxOvertime Q-02 (S1 8/200, S2 7/150 op 6) dan GET readback sama; operator/non-Admin PATCH => 403; operatorCount=0 diterima simpan lalu `evaluateShiftConfig` memberi `SHIFT_CONFIG_INCOMPLETE` (readiness blocker); input invalid operatorCount=-1 ditolak 400/422.
- Readiness: config shift valid => warning `SHIFT_CONFIG_*`/`NO_ACTIVE_SHIFT` hilang. Dengan blocker lain masih ada (`CALENDAR_SOURCE` default + `CYCLE_TIMES_PROVISIONAL`), overall readiness tetap BLOCKED.

### Safety/cleanup
- Snapshot semua row `ShiftConfig` sebelum test; restore by row id setelah test.
- Cleanup hanya user fixture prefix `SHIFT-HTTP-*`.
- Tidak ubah nilai produksi; tidak migration/DDL; tidak ubah `DATABASE_URL` global (hanya env proses test).

### Commands/results
- DB preflight: PASS (`current_database()=wpc_test_20261212`).
- `node --import=tsx --import=./tests/helpers/bootstrap.ts --test --test-concurrency=1 tests/db/shiftConfigRoutes.test.ts` (dengan WPC_TEST_DB/WPC_TEST_DATABASE_URL test): PASS 1/1.
- `npm run typecheck`: PASS.
- `npm run test`: PASS (313/313).
- `npm run build`: PASS.
- Frontend tests/typecheck/build: tidak dijalankan (tidak ada perubahan frontend).

### Readiness before/after (test fixture)
- Before patch (test mutated): operatorCount bisa 0 => `SHIFT_CONFIG_INCOMPLETE` muncul (blocked).
- After valid patch: shift config warnings clear; overall masih BLOCKED karena `CYCLE_TIMES_PROVISIONAL` + `CALENDAR_SOURCE` default (dan gate env Stage 4 tetap disabled).

### Remaining blockers
- `CYCLE_TIMES_PROVISIONAL` (5 nilai belum konfirmasi final).
- `CALENDAR_SOURCE` (production-calendar AppSetting belum tersimpan di produksi).
- ShiftConfig produksi masih perlu nilai aktual Admin (audit produksi 2026-12-16: operatorCount 0, S1 maxOvertime 9) ? tidak diubah oleh test.
- `STAGE4_OPERATIONS_ENABLED` belum aktif (hard gate 423).


## 12. Final Regression & UAT Preparation (2026-12-17)

### Preflight DB (fail-closed)
- Command: `npm run test:db:preflight` with `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL=postgresql://postgres:123456@127.0.0.1:5432/wpc_test_20261212?schema=public` (proses test terisolasi).
- PASS. `current_database()=wpc_test_20261212`, host `127.0.0.1`, port `5432`.
- Guard tetap fail-closed (`WPC_TEST_DB=1` wajib, URL test-only). Tidak ada migration/DDL/reset/truncate/cleanup manual.

### Full PostgreSQL DB suite (serial, concurrency=1)
- Command: `npm run test:db` (env test sama). Serial oleh script (`--test-concurrency=1`).
- Result: **260 PASS / 0 FAIL / 0 SKIP** (7 suites). Duration ~42.5s.
- Kedua test baru ikut berjalan dan PASS:
  - `productionCalendarRoutes.test.ts` ? "Admin PUT persists calendar for GET; non-Admin is denied; missing setting stays preview-only".
  - `shiftConfigRoutes.test.ts` ? "GET shows stored ShiftConfig; Admin can update/read back; non-Admin denied; readiness follows config".
- Cakupan regresi DB termasuk scanner/scan flow, printing/spool/recovery, inventory/stock/ledger/material, weekly plan CRUD/persist/approval/release/backlog, settings calendar, shift config. Tidak ada regresi.

### Non-DB regression
- Backend unit tests: **313 PASS / 0 FAIL**.
- Backend typecheck: PASS.
- Backend build: PASS.
- Frontend tests: **268 PASS / 0 FAIL**.
- Frontend typecheck: PASS.
- Frontend build: PASS. Warning saja (bukan gagal): Vite `[plugin:vite:reporter]` dynamic-import chunking warning untuk `frontend/src/lib/weeklyPlanApi.ts` (sudah ada; dynamic+static import). Tidak ada error build.

### Operational readiness (latest, code-level)
- `stage4ReadinessBlockers()` (kode saat ini): hanya `CYCLE_TIMES_PROVISIONAL: Lima cycle time Assy masih provisional.` A-02/A-06/A-08 sudah accepted/selaras gate.
- Hard gate env: `STAGE4_OPERATIONS_ENABLED` belum aktif => operasi Stage 4 blocked HTTP 423 (`STAGE4_OPERATIONS_DISABLED`) sampai env diset true oleh deployment setelah semua blocker clear.
- Config blockers runtime (tetap dicek saat preview/readiness): `SHIFT_CONFIG_INCOMPLETE` / `SHIFT_CONFIG_MISMATCH` / `NO_ACTIVE_SHIFT` bila ShiftConfig produksi belum valid; `CALENDAR_SOURCE` default bila AppSetting `production-calendar` belum tersimpan; `NO_DAILY_ALLOCATIONS`/master-data issues sesuai data.
- Audit produksi 2026-12-16 (historical, read-only; tidak diulang): operatorCount S1/S2=0, S1 maxOvertime=9, production-calendar belum tersimpan, 5 cycle time terisi tapi marker provisional masih aktif. Tidak ada query DB produksi pada sesi ini.
- Readiness gate **tidak diubah**.

### Blocker classification / checklist tindakan

**Admin (config DB produksi, via UI/API existing)**
- [ ] Isi `operatorCount` Shift 1 dan Shift 2 berdasarkan jumlah operator aktual (jangan mengarang).
- [ ] Pastikan Shift 1: `workHours=8`, `maxOvertimeMinutes=200`.
- [ ] Pastikan Shift 2: `workHours=7`, `maxOvertimeMinutes=150`.
- [ ] Simpan kalender produksi ke AppSetting `production-calendar` (default Senin-Jumat; konfirmasi hari kerja/libur/override resmi).

**Owner (keputusan bisnis)**
- [ ] Konfirmasi final lima nilai cycle time (5220AU50=57, 5220BA42=62, 75110B000P=68, 75110C000P=74, 75114W000P=81 detik) ATAU pertahankan status provisional.
- [ ] Jangan hapus `CYCLE_TIMES_PROVISIONAL` tanpa persetujuan eksplisit + alasan tertulis + update gate/test.

**DBA (managed runner yang disetujui, read-only audit dulu)**
- [ ] Audit 3 migration pending melalui managed runner yang disetujui: `20261212000000_add_stage4_allocation_fields`, `20261216090000_queue_item_no_sequence`, `20261216150000_stage4_reconciliation`.
- [ ] Rekonsiliasi migration dan sequence hanya setelah audit serta persetujuan DBA (termasuk sequence QueueItem no). Tidak ada DDL dijalankan sesi ini.

**Deployment**
- [ ] `STAGE4_OPERATIONS_ENABLED` tetap **tidak aktif** sampai semua blocker terverifikasi selesai.

### UAT checklist (dokumen saja; jangan persist/approve/release di DB produksi)
1. Admin konfigurasi shift dan kalender (ShiftConfig valid + simpan `production-calendar`).
2. Admin memastikan Master Data dan cycle time (5 part, nilai final/provisional jelas).
3. Buat Weekly Plan.
4. Calculate dan periksa overload/backlog (preview; pahami `operationalReady`/blockers).
5. Approval sesuai kewenangan (hanya setelah blocker clear + gate dibuka oleh keputusan resmi).
6. Release alokasi (hanya setelah approval valid).
7. Verifikasi QueueItem dan tanggal produksi (`productionDate=collectDate`, A-06 Opsi A).
8. Verifikasi stok/ledger tidak terjadi mutasi ganda (A-02 no-buffer; transaksi stok existing saja).
9. Verifikasi scan, antrean, dan monitoring produksi.
10. Verifikasi audit trail.

UAT ini disiapkan untuk lingkungan uji/staging yang disetujui. **Tidak dilakukan** persist/approval/release pada database produksi.

### Batasan dipatuhi
- Tidak akses/tulis DB produksi. Tidak ubah ShiftConfig/kalender produksi. Tidak ubah cycle time.
- Tidak migration/DDL/reset/truncate/cleanup manual. Tidak aktifkan Stage 4. Tidak ubah `DATABASE_URL` global.
- Tidak commit/push. Perubahan working tree lain dipertahankan.

## 13. Cycle Time display & allocation audit (2026-12-17)

### Source-of-truth review
- Master Cycle Time `GET /api/master/cycle-time` returns `ProductionPart.cycleTime` as `secondsPerPiece`; PATCH updates that same field by uppercased part number.
- `calculatePlanProduction()` loads `line.part.cycleTime` from Prisma and passes it to `computePlanAllocations()` as `cycleTimeSeconds`. Core derives unit duration and line total minutes from this value. Missing values stay missing; no production-path CT constant/fallback was found.
- Calculate response includes each computed line's `cycleTimeSeconds`; the UI now reads that field from the same daily allocation result used for minutes. It does not fetch CT separately.
- Existing DB HTTP PATCH → GET → calculate test uses an `HTTP4` prefixed fixture, not actual `5220BA42`/`75110B000P`. Test was not run because test DB variables were unavailable in agent process.
- No API/database production read was made. Current live CT values remain unverified. User-reported totals imply 57 seconds for `5220BA42` and 56 seconds for `75110B000P`; these are arithmetic inferences only.

### UI and regression
- “Alokasi Part & Shift” now shows Part Number, Cycle Time (detik/pcs), quantity, total minutes, and shift tujuan. Backlog shows same Cycle Time plus explicit “Tidak dialokasikan”.
- Both table rows source CT from `dailyAllocations[].lines[]`, not plan detail or a separate API request.
- Calendar fallback copy states calculation is preview-only.
- Unit fixture cross-check: `5220BA42` at 62s × 234 pcs = 241.8 min; `5220AU50` at 57s = 95 min for 100 pcs; `75110B000P` at 68s remains mapped to its own Part Number. These test values do not assert actual DB values.
- Existing unit cases confirm zero capacity sends all demand to backlog with `NO_ACTIVE_SHIFT`, zero shift allocation, and no overload; valid capacity continues allocating by algorithm.

### Verification and limits
- Agent PowerShell did not expose `WPC_TEST_DB=1` or `WPC_TEST_DATABASE_URL`; no DB preflight, DB test, or live endpoint call was made.
- Backend unit: 316/316 PASS; frontend tests: 270/270 PASS.
- Backend/frontend typecheck and build PASS. Frontend build emits existing `weeklyPlanApi.ts` dynamic/static chunk warning.
- No Cycle Time, ShiftConfig, calendar, production DB, migration/DDL, Stage 4 gate, commit, or remote changed.
- Stage 4 stays **NO-GO**. Admin must inspect current values through Master Data UI/API; do not infer that initial agreed values remain final.
