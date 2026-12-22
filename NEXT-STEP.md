# Next Steps

## Serah terima laptop kantor — Weekly Schedule Robot G (2026-12-20)

**Posisi terakhir:** Task 0–8 pada [rencana remediasi](docs/riwayat/rencana/2026-12-20-weekly-schedule-remediasi-audit.md) selesai untuk cakupan uji terisolasi di Linux. Mulai dari verifikasi salinan database kantor. Migrasi live dan aktivasi pilot masih menunggu persetujuan tertulis terpisah.

| Task | Hasil |
|---|---|
| 0 — Baseline | DB uji terisolasi dan fixture acuan 250 pcs siap. |
| 1 — Preview | Konfirmasi terikat ke hasil preview. Preview usang ditolak; retry valid tidak membuat antrean kedua. |
| 2 — Rilis | `/schedule` membuat rilis Robot G baru dengan klaim unik per PN/tanggal/shift. `/release` tetap melayani nonpilot dan replay historis yang terbukti. |
| 3 — History | Admin melihat riwayat per revisi, pelaku, waktu, dan perubahan Qty Collect saat edit. Rencana lama tetap terbaca. |
| 4 — Pembulatan | Pembulatan dan backlog tampil terpisah. Jam produksi baru tersimpan di snapshot; snapshot lama tetap terbaca. |
| 5 — User Skill | Admin melihat operator aktif berkualifikasi per PN. Daftar ini bukan roster shift. |
| 6 — UI | Daftar, form, picker, tab keyboard, dan kartu shift diverifikasi dengan fixture responsif. |
| 7 — Scan dan stok | Retry tidak menggandakan ledger. Koreksi transaksi stock-only tetap melalui rekonsiliasi manual. |
| 8 — UAT | Draft sampai antrean, cetak dengan stub, scan, dan ledger diuji. Satu cetak `+25`, satu pickup `−25`, saldo neto `0`. |

**Bukti Linux:** backend 381/381, frontend 372/372, DB terisolasi 315/315 tanpa skip. Typecheck dan build kedua sisi lulus. Browser UAT 72/72 (57 sebelum shift, 15 saat shift). Lihat [bukti UAT](docs/bukti-qa/weekly-schedule-uat-20261220/evidence.json) dan [bukti UI responsif](docs/bukti-qa/weekly-schedule-responsive-20261220/task-6-evidence.md). Replay setelah Master Data `process`/`type` berubah juga lolos regresi. Detail kuantitas awal per PN/tanggal pada event Create History masih ditunda.

### 1. Ambil kode dari GitHub

Clone ke folder baru agar checkout dan konfigurasi lama tetap tersedia:

```sh
git clone --branch feature/lanjutan-wpc https://github.com/ahmadgalihsaputro/welding-production-control.git wpc-weekly-schedule
cd wpc-weekly-schedule
git log -1 --oneline
```

Gunakan konfigurasi kantor sebagai acuan untuk `backend/.env` dan konfigurasi frontend jika ada. Jangan salin `.env`, URL tes, atau dump Linux. Set `STAGE4_OPERATIONS_ENABLED=false` di backend, termasuk di environment proses. Jalankan frontend dalam mode biasa tanpa opt-in `VITE_WPC_UAT_STAGE4`.

### 2. Uji pembaruan pada salinan database kantor

1. Backup DB kantor dengan prosedur kantor, lalu restore ke database terpisah untuk pengujian. Arahkan `DATABASE_URL` di checkout baru ke **salinan**. Pastikan environment proses tidak menunjuk ke DB asli. Cek nama DB, host, port, dan schema sebelum lanjut.
2. Dari folder `backend`, pasang dependency dan cek riwayat migrasi:

   ```sh
   npm ci
   npx prisma migrate status
   ```

3. Bila baseline sebelumnya sudah lengkap, empat migrasi baru yang mungkin belum tercatat:

   - `20261219100000_weekly_plan_release_snapshot`
   - `20261220120000_weekly_plan_schedule_fingerprint`
   - `20261220130000_weekly_plan_release_slots`
   - `20261220140000_weekly_plan_history_events`

   Migrasi ini menambah kolom nullable, tabel, dan indeks tanpa mengisi ulang data historis. Jika riwayat berbeda, ada migrasi gagal, atau objek pending sudah ada, berhenti dan cek riwayat serta struktur database. Audit lama pernah menemukan perbedaan schema; lihat [runbook rekonsiliasi](docs/riwayat/weekly-plan/STAGE4-PRODUCTION-DEPLOYMENT-RUNBOOK.md). Status migrasi saja tidak membuktikan struktur aktual cocok.
4. Setelah riwayat dan schema **salinan** cocok dengan baseline, terapkan migrasi pending pada salinan. Jika status sudah terbaru dan struktur cocok, lewati `migrate deploy`. Pastikan status akhir terbaru sebelum menyalakan aplikasi.

   ```sh
   npx prisma migrate deploy
   npx prisma migrate status
   npm run prisma:generate
   npm test
   npm run build
   ```

5. Dari `frontend`, jalankan `npm ci`, `npm test`, dan `npm run build`. Mulai backend dan frontend dengan `npm run dev` di terminal masing-masing. Cek `/health` di backend, login, daftar Weekly Schedule, detail rencana lama, dan History. Cocokkan jumlah rencana, antrean, dan saldo stok sebelum dan sesudah migrasi.

Jangan jalankan `migrate reset`, `db push`, `migrate resolve`, seed, atau sinkronisasi workbook untuk mengejar hasil di atas. `npm run test:db` hanya untuk DB fixture `wpc_test_*` yang lolos preflight, bukan salinan data kerja kantor.

### 3. Setelah uji salinan lulus

- Jika uji gagal, pertahankan aplikasi lama dan DB asli. Catat error dan status migrasi sebelum mencoba perbaikan.
- Sebelum migrasi DB operasional, minta persetujuan tertulis, siapkan backup yang bisa dipulihkan, dan jadwalkan waktu henti penulis data.
- Sebelum aktivasi pilot, putuskan cakupan PN, antrean lama, konflik rencana, pekerjaan lewat shift, kalender resmi, User Skill, dan prosedur penghentian/pemulihan. Cetak fisik belum diuji.
- Bagian setelah ini mencatat checkpoint historis. Gunakan panduan serah terima di atas untuk pembaruan kantor.

## Logika utama Weekly Schedule — aturan 2026-12-20
- Acuan terbaru: `docs/superpowers/plans/2026-12-20-weekly-schedule-qty-collect-dan-antrean-assy.md`. Aturan rata mingguan 2026-12-19 di bawah ini sudah digantikan untuk kalkulasi baru.
- Pertahankan Qty Collect tersimpan per tanggal. Bulatkan target tanggal itu ke jumlah box utuh minimum; bagi box S1:S2 dengan bobot 8:7 dan half-up. Jangan pindahkan kekurangan ke tanggal lain.
- Kapasitas kurang atau data tidak siap tetap menghasilkan kekurangan/backlog yang bisa dilacak. Opsi partial box tidak membelah target harian yang sudah dibulatkan.
- Gate Stage 4 tetap tertutup di luar tes terisolasi. Snapshot, retry idempoten, audit, antrean historis, dan stok tidak boleh dihapus atau digandakan.

## Finalisasi Browser UAT Weekly Schedule Tahap A — 2026-12-18
- **Tahap A implementation:** implementasi lokal Weekly Schedule dan Qty Collect selesai untuk cakupan yang diuji; tidak mengklaim dukungan nyata 33 line/300+ PN.
- **Browser UAT PASS:** picker 5 PN, filter line/process, pencarian dan empty state, pilihan satu/beberapa PN, Qty Collect per tanggal, kosong vs `0`, paste TSV, Enter/Tab/Shift+Tab, filter dengan nilai tetap utuh, simpan draft, daftar/cari `[UAT]`, detail, edit, dan readback DB.
- **Pointer submit PASS:** Playwright Chromium memakai mouse move/down/up nyata pada tombol enabled. Bounding box `(x=1057.42,y=816.41,w=147.58,h=42)`; `elementFromPoint` menunjuk tombol, tanpa overlay. `pointerdown`, `pointerup`, dan `click` diterima dengan `isTrusted=true`; POST `/api/weekly-plan` merespons 201. Draft `[UAT] Pointer Submit Verification`, `WPP-261218-3NPT`, tersimpan sebagai draft di UAT DB dengan empat nilai 2. Anomali sebelumnya berasal dari jalur DOMShell click, bukan bug UI. Matcher URL ad hoc cocok prematur dengan `/new`; PASS didasarkan pada trusted pointer event, HTTP 201, dan readback DB.
- **Browser BLOCKED oleh dataset:** pagination multi-halaman (picker/grid hanya 5 kandidat); uji browser `MASTER_DATA_MISSING` (Cycle Time 5 kandidat eligible lengkap); edit draft Robot G historis (tidak ada draft historis).
- **Dataset UAT:** 1 line Robot G, 31 PN dari snapshot Master Data, 15 WorkArea; 1 record lama `DBG4-MD` tetap dipertahankan, sehingga tabel DB berisi 32 part. Hanya 5 PN eligible di picker. Dukungan nyata lintas 33 line/300+ PN belum terbukti.
- **DB integration PASS terpisah dari browser:** `backend/tests/db/weeklyPlan.test.ts` 23/23, 0 fail/skip, serial pada `wpc_test_20261212/public`. Mencakup CRUD, validasi, RBAC, daily Qty Collect/zero, snapshot Robot G, serta round-trip Assy multi-line fixture. Ini bukan bukti populasi 33-line Master Data atau dukungan operasional lintas 33 line.
- **Stage 4:** calculate, persist, approval, release tidak dijalankan; gate tetap tertutup. Tidak ada perubahan schema/migration atau Master Data.
- Screenshot browser dan pointer: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-browser-uat-tahap-a-20261218` dan `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-pointer-submit-20261218\pointer-submit-result.png`. Tidak ada perubahan kode; tidak mengulang regression suite.
- **Kesimpulan:** Tahap A selesai untuk cakupan data yang tersedia. Tiga batas uji tetap: pagination multi-halaman, `MASTER_DATA_MISSING` di browser, dan edit historis Robot G.

## Keputusan arsitektur multi-line — 2026-12-18 (rekomendasi; belum disetujui)
- Detail diagram, matriks enam Item Type, perbandingan kapasitas A/B/C, dependensi A–C, test, dan enam keputusan owner: `docs/superpowers/plans/2026-12-18-weekly-schedule-33-line-backend-expansion.md` bagian **Keputusan arsitektur lanjutan**.
- Rekomendasi: Tahap A untuk Assy aktif/non-placeholder pada `ProductionPart(line,type,process)` yang cocok WorkArea. Pertahankan perilaku Robot G historis; kandidat baru tanpa WorkArea/packaging ditolak. Qty Collect multi-line tidak otomatis layak kalkulasi Stage 4.
- Tahap B disarankan kapasitas **per Production Line** dengan roster S1/S2 nyata. ShiftConfig sekarang global; jangan kalikan kapasitas global per line. Jika resource dibagi, pilih pool WorkArea/resource eksplisit setelah bukti operasi; satu pool global hanya jika benar-benar terbukti.
- Tahap C perlu rincian qty S1/S2 per PN/day dan aturan routing sebelum persist, approval, atau release. Semua gate Stage 4 tetap tertutup; schema/migration B/C hanya proposal.
- Menunggu persetujuan pengguna atas eligibility, model kapasitas dan sumber operator/mesin, cakupan Sub Assy, leveling/dua shift, schema aditif, serta konflik dua WPP dengan PN/tanggal sama. 33 line/300+ PN hanya target; database produksi tidak diakses. Pengujian nanti memakai mock atau schema `public` read-only sampai izin tulis terpisah; catatan test DB lama di bawah bersifat historis. Tidak ada coding, test baru, migration, commit, atau push.

## Rencana ekspansi Weekly Schedule — 2026-12-18 (analisis saja)
- Rencana teknis: `docs/superpowers/plans/2026-12-18-weekly-schedule-33-line-backend-expansion.md`. Tidak ada implementasi, perubahan database, migrasi, atau aktivasi Stage 4.
- Akar gap: `isEligibleAssyPart` dan validasi POST/PATCH hanya menerima Assy Robot G aktif; form meminta filter master yang sama. Schema WPP sudah dapat menampung banyak PN unik, masing-masing bersnapshot line dan hari collect.
- Penghambat lain: `ProductionPart.line` string tanpa FK ke `WorkArea`; kapasitas ShiftConfig dan kalkulasi/backlog saat ini global per tanggal, bukan per Production Line. Jumlah 33 line/300+ PN pada Master Data belum dihitung secara read-only; fixture frontend tidak membuktikan populasi DB.
- Langkah berikut: inventaris read-only mapping `(line,type,process)` dan coverage WorkArea; sepakati jenis part, perlakuan placeholder/part tanpa WorkArea, dan kapasitas antar-line. Lalu kerjakan eligibility/picker, CRUD skala, preview, dan kesiapan persist/approval/release sebagai tahap terpisah. Jangan ubah Stage 4 gate atau rilis produksi.
- Tes lama 326/326 backend dan 295/295 frontend tetap catatan checkpoint terdahulu, **bukan** verifikasi ekspansi. Instruksi test DB lama telah diganti kebijakan mock atau `public` read-only sampai izin tulis terpisah. Tidak ada commit/push.

## Weekly Schedule Workspace — 2026-12-18
- Implementasi lokal: daftar compact dengan pencarian server sebelum pagination, filter draft/approved/released/history, tautan WPP, metrik line/PN/demand, dan alur SPA ke detail.
- Form Qty Collect: full-state 40 PN/halaman, filter line/PN/kelengkapan, grup line, bulk isi nol hanya sel kosong setelah konfirmasi, paste Excel atomik lintas halaman, Enter lintas halaman, Tab native. Create/edit menuju WPP detail.
- Detail: Qty Collect tersimpan, ringkasan, alokasi, backlog preview terpisah, data tersimpan, persetujuan, rilis, dan history audit. Status approved/released/cancelled tetap benar; Stage 4 tetap terkunci.
- Verifikasi: backend unit **326/326**, frontend **295/295**; kedua typecheck dan build lulus. Vite memberi warning chunking existing `weeklyPlanApi.ts`.
- Guard DB preflight berhenti pada `WPC_TEST_DB=1 wajib.`; jangan jalankan DB tests sebelum preflight `wpc_test_20261212` lulus. DOMShell gagal `ECONNREFUSED`; screenshot before/after dan UAT browser 33 line/300+ PN belum tersedia.
- Batas bisnis: backend masih menerima Assy Robot G aktif saja; 33-line fixture membuktikan filter/state frontend, **bukan** otorisasi simpan 33 line. Jangan ubah eligibility tanpa keputusan eksplisit.
- Lanjut: uji browser read-only dan preflight DB terjaga saat akses tersedia. Tidak ada migrasi, produksi write, kalkulasi, approval, release, commit, atau push.

## Completed
1. ~~Review Stage 4 Implementation~~ — COMPLETED. Core functions parameterized with capacity, ShiftConfig/ProductionCalendar loaded, operationalReady gate implemented.
2. **Approval & Release Implementation:** Backend complete and verified. Review `STAGE4-APPROVAL-RELEASE-VERIFICATION.md`.
3. **PostgreSQL Test Harness Regression:** Fixed bootstrap, 569 tests passing (258 DB + 311 backend unit).
4. **Stage 4 Operational Readiness Audit:** Completed read-only. Report: `STAGE4-OPERATIONAL-READINESS-AUDIT.md`.
5. **Q-02 Validation Enforced:** ShiftConfig create/update validates S1 workHours=8, S1 maxOvertime≤200, S2 workHours=7, S2 maxOvertime≤150 (backend `shiftQ02Refine`, frontend `validateShiftConfigs`, `ShiftsPage` input limits). Verified: backend typecheck/build + 305 unit tests pass, frontend typecheck/build pass.
6. **Production Calendar Integration:** Single `production-calendar` AppSetting now drives Admin API, Weekly Plan date preview, Stage 4 allocation/load leveling, and scan target dates. Defaults are Monday–Friday; missing setting remains preview-only and readiness-blocked. Details in `docs/superpowers/weekly-production-planning/STAGE4-OPERATIONAL-READINESS-AUDIT-CHECKPOINT.md`.

## Decision Consolidation (2026-12-17)
- **A-02 Buffer 4 jam:** keputusan pengguna = tahap awal **tanpa buffer**; jangan tambah formula buffer. Pakai mekanisme transaksi stok existing. Status keputusan: deferred/no-buffer awal, **selaras gate** (2026-12-17). `A-02_PENDING` dihapus dari `backend/src/middleware/stage4Operations.ts` karena tidak ada formula buffer diimplementasikan; tidak ada perubahan stock/ledger/inventory logic. Blocker lain tetap aktif.
- **Cycle time 5 part:** nilai awal yang diizinkan pengguna/Admin-editable = 5220AU50 57, 5220BA42 62, 75110B000P 68, 75110C000P 74, 75114W000P 81 detik/pcs. Nilai DB sekarang belum terverifikasi. `CYCLE_TIMES_PROVISIONAL` tidak lagi menjadi blocker kode; jangan ubah Master Data tanpa konfirmasi operasional.
- **Kalender produksi:** default Senin–Jumat; Admin boleh edit hari kerja/libur/override. API/UI sudah ada, tetapi setting harus disimpan/dikonfirmasi Admin.
- **Shift target bisnis (dikonfirmasi):** Shift 1 workHours 8, overtime max 200 menit. Shift 2 workHours 7, overtime max 150 menit.
- **A-06/A-08 (2026-12-17, accepted initial):** A-06 Opsi A `productionDate = collectDate` (tanpa offset; ProductionCalendar tetap sumber hari kerja/load leveling). A-08 Opsi A cycle time efektif (`qty * cycleTimeSeconds / 60`, tanpa 0.85/double correction). Gate A-06/A-08 dihapus; logic existing sudah sesuai.
- **Gate bisnis:** A-02/A-06/A-08 sudah selaras dan `businessBlockers` kosong. Operasi tetap tertutup oleh `STAGE4_OPERATIONS_ENABLED`; ubah nilai Cycle Time/packaging hanya setelah sumber operasional dikonfirmasi.

## Status keputusan bisnis dan data
3. **A-06 Production Date Offset:** accepted initial 2026-12-17 (Opsi A). `productionDate = collectDate`, no offset. `A-06_PENDING` dihapus.
4. **A-08 Cycle time efektif:** accepted initial 2026-12-17 (Opsi A). CT efektif langsung, no 0.85, no double correction. `A-08_PENDING` dihapus.
5. **Cycle time 5 part:** nilai awal tersedia/admin-editable, tetapi data DB sekarang belum diverifikasi. Kode tidak lagi menahan operasi dengan `CYCLE_TIMES_PROVISIONAL`; jangan ubah nilai tanpa konfirmasi operasional.
6. **A-02 no-buffer awal:** selaras. Bukan blocker readiness; tidak ada formula buffer baru; transaksi stok existing tetap.

## Analisis historis A-06 / A-08 (2026-12-17, sebelum keputusan)
Catatan berikut merekam analisis sebelum keputusan tercatat pada bagian Decision Consolidation.
### A-06 (production date vs collect date)
- Pada saat analisis dibuat: `weeklyPlan.ts` mengambil collect date hari kerja dalam periode; `productionPlanningCore.ts` menetapkan `productionDate = collectDate`. Persist memakai `alloc.productionDate`; release memvalidasi hari kerja `productionDate ?? collectDate` dan menulis QueueItem/kanban code dengan tanggal produksi. Saat itu `A-06_PENDING` masih blocker; keputusan A-06 kemudian diterima.
- Opsi A (current): production=collect. Dampak: sederhana, period/load-leveling/queue langsung. Risiko: tidak ada slack sebelum collect.
- Opsi B (1 hari kerja sebelum collect): mundur pakai kalender (skip weekend/libur/override). Dampak: production bisa pindah ke hari/minggu sebelumnya; period/load-leveling/release semantics QueueItem.collectDate perlu aturan; perlu previous-working-day + horizon.
- Contoh konkret (Mon-Fri, libur Jumat 2026-12-26, collect Senin 2026-12-29): A => produksi 2026-12-29. B => lewati 28 Minggu/27 Sabtu/26 libur => produksi Kamis 2026-12-25. Boundary: collect Senin pertama periode bisa jatuh sebelum periodStart.
- Rekomendasi teknis: pertahankan A untuk initial release kecuali owner butuh slack; jika pilih B, tetapkan dulu aturan boundary period, makna field collect/production pada QueueItem, dan horizon kalender. Risiko tunda: plan/release date semantics ambigu.

### A-08 (cycle time ideal vs efektif / efisiensi 85%)
- Pada saat analisis dibuat: `kanbanAllocation.ts`/`productionPlanningCore.ts` memakai `durationSeconds = pcs * cycleTimeSeconds` langsung (tanpa 0.85), sesuai asumsi cycle time efektif. Saat itu `A-08_PENDING` dan `CYCLE_TIMES_PROVISIONAL` masih blocker; A-08 kemudian diterima dan blocker bisnis dihapus.
- Opsi A (efektif): pakai CT langsung. Opsi B (ideal): `CT_efektif = CT/0.85` => menit +17.65%, kapasitas pcs -15%.
- Contoh (CT awal 57/62/68/74/81 detik, S1 normal 480m): Opsi A pcs max 505/464/423/389/355; Opsi B 429/394/360/330/302. S1 max 680m: A 715/658/600/551/503; B 607/559/510/468/427.
- Contoh konkret demand 400 pcs, CT 68: A = 453.33 menit (cukup S1 normal). B = 533.33 menit (butuh OT 53.33 menit).
- Rekomendasi teknis: owner harus nyatakan CT tersimpan = efektif atau ideal. Jangan terapkan 0.85 sebelum itu; jangan double-count (waktu dibagi 0.85 sekaligus kapasitas dikali 0.85). Risiko tunda: overload/backlog/OT bisa salah arah ~17.65%.

### Keputusan yang diminta saat analisis (sudah diterima 2026-12-17)
- A-06: pilih A (`productionDate = collectDate`); keputusan awal diterima. Opsi B tidak dipakai.
- A-08: pilih A (cycle time efektif, tanpa koreksi 85%); keputusan awal diterima. Nilai Master Data saat ini tetap perlu diverifikasi sebelum perubahan.

## Snapshot konfigurasi historis — belum terverifikasi per 2026-12-19
Nilai di bawah berasal dari pemeriksaan lama, bukan pembacaan kondisi sekarang. DB tidak terjangkau; jangan gunakan catatan ini untuk mengubah konfigurasi.
8. **Shift 1:** snapshot lama mencatat `operatorCount=0` dan `maxOvertimeMinutes=9`; nilai sekarang belum diketahui. Target referensi Q-02: 8 jam kerja, lembur maks. 200 menit.
9. **Shift 2:** snapshot lama mencatat `operatorCount=0`; nilai sekarang belum diketahui. Target referensi Q-02: 7 jam kerja, lembur maks. 150 menit.
10. **Production Calendar:** snapshot lama membaca default Senin–Jumat; setting, hari libur, dan override sekarang belum diketahui.
11. **Env var:** kode backend menolak operasi kecuali `STAGE4_OPERATIONS_ENABLED=true`; nilai runtime sekarang belum diverifikasi.

## Next Actions (After Business Decisions + Admin Config)
12. **Business (done initial):** A-06 Opsi A dan A-08 Opsi A diterima 2026-12-17; blocker keputusan bisnis sudah dihapus dari kode.
13. **Data verification:** saat DB tersedia, verifikasi nilai Cycle Time, packaging, shift, kalender, dan role Admin. Jangan ubah Master Data atau gate tanpa nilai operasional terverifikasi dan persetujuan yang sesuai.
14. **Schema Migrations (approved window only):** `prisma migrate resolve --applied` untuk 3 pending migrations (columns already exist).
15. **QueueItem Sequence (approved window only):** apply migration `20261212000001_add_queue_item_no_sequence` (additive).
16. **Run DB Tests:** `npm run test:db` on staging after approved migrations.
17. **Production Planning Calculation:** Only after all blockers/config resolved and owner-approved gate changes applied.

## PostgreSQL Regression
- Fixed `backend/package.json` so `test:db:preflight` uses the same `node --import=tsx --import=./tests/helpers/bootstrap.ts` preload as `test:db`.
- Preflight PASS: bootstrap set the isolated Prisma datasource and verified `current_database() = wpc_test_20261212`.
- Earlier DB regression PASS: 258/258 tests, concurrency 1. No migrations or DDL ran.
- Calendar API, load leveling, and readiness were covered by backend unit tests; Weekly Plan persistence, approval/release, backlog, and DB paths were covered by DB tests.
- Current regression totals: backend unit 311/311; frontend 268/268. Backend/frontend typecheck and builds passed.

## Production Calendar PostgreSQL Integration
- Added `backend/tests/db/productionCalendarRoutes.test.ts`; it uses the real HTTP app, guarded test Prisma datasource, and `wpc_test_20261212`.
- Fresh preflight PASS. Focused DB run PASS: 16/16 tests across calendar integration and Weekly Plan CRUD, serial.
- Calendar test proves default GET does not insert `AppSetting`, non-Admin PUT returns 403, Admin PUT persists workdays/holiday/collective leave/working override, and GET reads them back.
- The test snapshots and restores the exact `production-calendar` row and deletes only its generated user IDs. Backend calendar/readiness unit tests PASS 20/20; backend typecheck PASS.

## Full PostgreSQL Regression After Calendar Test (2026-12-17)
- Fresh preflight PASS: `current_database() = wpc_test_20261212`; bootstrap ran before Prisma import, with `WPC_TEST_DB=1` and explicit test URL.
- `npm run test:db` PASS: **259/259**, 0 failures, 0 skipped, concurrency 1. `productionCalendarRoutes.test.ts` ran and passed.
- Backend unit tests PASS: **311/311**. Backend typecheck PASS.
- Read-only post-suite check confirmed database identity and zero remaining users with the calendar fixture prefix. `production-calendar` row remains present; test cleanup restores its saved value and timestamp or removes only that exact key if absent beforehand.
- No migration, DDL, production access, commit, or push. Full frontend regression not rerun; no frontend files changed in this task.

## Production Schema/Migration Audit — Blocked (2026-12-17)
- No approved production datasource was available in this process: `DATABASE_URL` was unset. `.env` was not read.
- No production query ran. Do not treat the 2026-12-16 figures (27/30 migrations, `MAX(QueueItem.no)=5`, no sequence) as current.
- The migration files currently in the repository are `20261212000000_add_stage4_allocation_fields`, `20261216090000_queue_item_no_sequence`, and `20261216150000_stage4_reconciliation`.
- Resume only through the approved production read-only runner. Verify `wpc/public`, host/server, and `transaction_read_only=on` before catalog or migration-history queries.
- No migration, DDL, sequence operation, or production write was performed. Await approved read-only access before updating status or executing any plan.
- Managed-runner package prepared: `docs/superpowers/weekly-production-planning/STAGE4-PRODUCTION-READONLY-AUDIT.md` and `STAGE4-PRODUCTION-READONLY-AUDIT.sql`. It gates catalog reads on approved server identity and contains no automatic connection.

## Restrictions Maintained
- No database writes during audit/design phase
- No migrations executed yet
- No commits or pushes
- `STAGE4_PERSIST_ACTIVATED` remains `false`
- DB tests run only on isolated `wpc_test_20261212`

## Weekly Schedule Audit Continuation (2026-12-17)
- Read-only transaction on `wpc/public` confirmed `5220BA42` cycleTime=57s, packaging=39; `75110B000P` cycleTime=56s, packaging=25. These differ from historical provisional values; do not edit master data without approval.
- Draft `WPP-261217-8R8C` has 775 pcs of `75110C000P`, cycleTime=57s, distributed across Dec 21–24 as 194/194/194/193. Allocation fields remain unset.
- Shift 1 and Shift 2 are active but each has `operatorCount=0`; `production-calendar` AppSetting is absent. Zero allocation and full backlog in preview match zero available capacity; no code defect confirmed.
- `Calculate` route is preview-only unless explicit persistence query flags are sent. No calculation, persist, approval, release, or other mutation was triggered.
- Browser check blocked: `127.0.0.1:5173` refused connection. Existing DOMShell tab on `localhost:5174` is not the configured active frontend and was not used for findings.
- Backend unit tests 316/316 and frontend tests 270/270 pass; both typechecks pass. DB integration tests and builds not run.
- No application code changed. Further progress needs active frontend on port 5173 and Admin confirmation/configuration; see `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-AUDIT.md`.

## Weekly Schedule Browser/API Verification (2026-12-17)
- Authenticated Admin UI at `http://localhost:5174/production/weekly-plan` was inspected, as explicitly requested; no port-5173 assumption used.
- Create form showed 0 working days and no parts with blank dates. Draft detail `WPP-261217-8R8C` showed 775 pcs / 4 workdays; calculation was not run.
- Read-only Master Cycle Time GET returned `5220BA42=57s`, `75110B000P=56s`, and `75110C000P=57s`. Detail displays the matching `75110C000P` value and stored 57s.
- Read-only ShiftConfig GET: both shifts active, operatorCount=0; S1 overtime=200, S2 overtime=150. Production-calendar GET returned default Mon–Fri, no holidays, source `default`.
- Allocation, backlog preview, and calculation-based readiness/warnings remain unverified because triggering preview was prohibited. Detail says “Belum dihitung”; saved allocation fields are null.
- No UI defect proven; no app code changed. Browser screenshots were captured in DOMShell output but not saved as named artifacts.
- No mutation API, DB access, test/build, save, calculation, approval, release, commit, or push.

## Weekly Schedule Preview Verification (2026-12-17)
- Ran `Hitung (Preview)` only for existing draft `WPP-261217-8R8C` in authenticated Admin UI at `http://localhost:5174`; no persistence flags or save action used.
- Preview demand 775 pcs; planned 0; backlog 775; S1/S2 0; overtime/spare/overload 0. Invariants passed: planned = S1 + S2; allocated + backlog = demand.
- Live Cycle Time 57 seconds/pc gives 736.25 backlog minutes total; daily minutes are 184.30, 184.30, 184.30, and 183.35 for demand 194/194/194/193.
- All 4 days show no active shift and full daily backlog. Kanban rows show one partial kanban per day, not allocated to a shift.
- Readiness remains blocked: provisional Cycle Time awaits owner confirmation; both active shifts have `operatorCount=0`; calendar uses unsaved default fallback. Warnings: `SHIFT_CONFIG_INCOMPLETE` for S1/S2, `NO_ACTIVE_SHIFT`, and `CALENDAR_SOURCE`.
- Data Tersimpan tab says no allocation has been saved; preview remains labeled unsaved. Post-preview screenshot captured in DOMShell output, not saved as a named image.
- No confirmed UI/calculation defect. No app code, config, or data changed; no persist, approval, release, tests/builds, commit, or push.
- Next: Admin confirms actual operator counts and saves approved calendar; owner confirms provisional Cycle Time. Keep Stage 4 blocked until gates clear.

## Final Regression & UAT Prep (2026-12-17)
- DB preflight PASS (`wpc_test_20261212`). Full DB suite serial PASS: 260/260, 0 fail, 0 skip. Termasuk `productionCalendarRoutes.test.ts` dan `shiftConfigRoutes.test.ts`.
- Backend unit 313/313 PASS. Frontend 268/268 PASS. Backend/frontend typecheck+build PASS. Frontend build warning existing only: Vite dynamic-import chunking `weeklyPlanApi.ts` (bukan error).
- Readiness aktual (code): blocker bisnis `CYCLE_TIMES_PROVISIONAL` saja; A-02/A-06/A-08 selaras. Runtime config blockers tetap mungkin: shift/calendar/master-data. Env gate: `STAGE4_OPERATIONS_ENABLED` belum aktif (423).
- Tidak ada migration/DDL/reset/truncate/cleanup manual/aktivasi Stage 4/akses DB produksi.

## Prompt 2/2 — Weekly Plan, Cycle Time, Capacity (2026-12-17)
- Form buat/edit Weekly Plan kini memakai `FormDialog` native yang sudah ada; Save/Batal sejajar, validasi tetap.
- API GET detail dan calculate menampilkan `ProductionPart.cycleTime` live; engine juga membaca relasi Master Data, bukan snapshot lama.
- Test HTTP terisolasi ditambahkan untuk ubah Cycle Time via Master Data lalu verifikasi GET detail dan kalkulasi berikutnya.
- Kapasitas nol mengirim semua demand ke backlog, tanpa alokasi fiktif dan tanpa status overload. Warning `NO_ACTIVE_SHIFT` dideduplikasi.
- Readiness UI membedakan Cycle Time missing/provisional, ShiftConfig, kalender fallback, dan master data umum.
- Verifier tunggal hanya menerima URL eksplisit `localhost`/`127.0.0.1` database `wpc_test_*`, schema `public`; tidak memakai nilai expected.
- Backend unit 314/314, frontend 269/269, backend/frontend typecheck dan build PASS. DB preflight menolak karena `WPC_TEST_DB` tidak diset; integration test baru belum berjalan.
- Nilai Cycle Time aktual `5220BA42` tidak diverifikasi lewat API produksi. Tidak akses DB/API produksi; tidak mengubah nilai.
- Script invalid root/`backend/`/TypeScript dihapus setelah pencarian dependency; sisa referensi hanya catatan historis.
- Gate Stage 4 tetap tertutup. Blocker tetap konfirmasi final Cycle Time, operatorCount/config shift aktual, kalender tersimpan, migrasi/aktivasi terpisah.

## PostgreSQL preflight diagnosis (2026-12-17)
- Preflight berhenti sebelum Prisma/PostgreSQL: proses PowerShell tidak memiliki `WPC_TEST_DB` maupun `WPC_TEST_DATABASE_URL`. Bootstrap mewajibkan `WPC_TEST_DB=1` di `backend/tests/helpers/bootstrap.ts:54-55`.
- Tidak ada koneksi yang dicoba. Tidak ada URL yang diparsing; host, port, dan database tidak tersedia untuk dilaporkan.
- Rantai perintah sudah benar: package script memuat `tsx` lalu bootstrap sebelum `printTestDb.ts`; guard memvalidasi URL dan bootstrap registration sebelum Prisma import, lalu membandingkan `current_database()`.
- Temuan kebocoran log diperbaiki: bootstrap hanya mencetak host, port, nama DB, dan status validasi; error validasi disanitasi. Test dummy memastikan username, password, parameter, dan URL tidak muncul.
- Jalankan dari satu PowerShell yang sama: `$env:WPC_TEST_DB='1'`; `$env:WPC_TEST_DATABASE_URL='<URL loopback ke wpc_test_20261212, schema=public>'`; lalu `npm run test:db:preflight` dari `backend`. Jangan tampilkan URL.

## Redaksi credential log test harness (2026-12-17)
- `backend/tests/helpers/bootstrap.ts` tidak lagi mencetak `target.url`; log diagnostik terbatas pada host, port, database, dan status.
- Error validasi melewati redactor yang menyamarkan URL PostgreSQL, username/password, dan nilai query. Mekanisme bootstrap, Prisma isolation, dan guard tidak berubah.
- Test dummy URL membuktikan output diagnostik dan error tidak berisi username/password palsu, secret query, schema parameter, atau URL lengkap.
- Test redaksi 10/10; backend unit 315/315; typecheck/build PASS. Tidak ada koneksi DB.

## Live Cycle Time display & allocation audit (2026-12-17)
- Source flow: Master Cycle Time GET/PATCH maps `secondsPerPiece` directly to/from `ProductionPart.cycleTime`; calculate service loads `line.part.cycleTime` and passes it to the core. No hard-coded Cycle Time fallback appears in the production calculation path.
- Existing PATCH → GET → calculate HTTP test only uses `PREFIX + OK` fixture, not actual `5220BA42` or `75110B000P`; it remains unrun because DB-test environment is unavailable.
- UI now shows `cycleTimeSeconds` from each calculation response `dailyAllocations[].lines[]` beside Part Number, quantity, total minutes, and shift destination. Backlog rows show “Tidak dialokasikan”. No separate CT fetch can drift from the calculation.
- No-capacity behavior remains backlog-only (`NO_ACTIVE_SHIFT`, zero shift pcs, no overload); valid-capacity allocation stays covered by existing unit tests. Calendar fallback now explicitly says calculation is preview-only.
- Unit fixture verifies `5220BA42` 62s × 234 pcs = 241.8 min, `5220AU50` 57s, and `75110B000P` 68s without Part Number swaps. This does not establish current production/test DB values.
- User UI totals mathematically correspond to 57s (`5220BA42`) and 56s (`75110B000P`). Live Master Data values were not read; no Cycle Time, ShiftConfig, calendar, or production data changed.
- Backend unit 316/316; frontend tests 270/270; backend/frontend typecheck and build PASS. Frontend build retains existing `weeklyPlanApi.ts` chunking warning.
- DB preflight was not run: this PowerShell process lacks `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL`. Stage 4 remains NO-GO.

## Manual UAT checkpoint (2026-12-17)
- Browser UAT status: **BLOCKED / PENDING**. Agent has no browser session/DOMShell executor; no visual or authenticated live-data checks were performed.
- User-fillable checklist: [STAGE4-MANUAL-UAT-CHECKLIST.md](./docs/riwayat/weekly-plan/STAGE4-MANUAL-UAT-CHECKLIST.md).
- Checklist covers modal, exact Master Data part identifiers/values, allocation/backlog comparison, ShiftConfig, ProductionCalendar, existing Weekly Plan allocation/readiness, findings, and optional screenshots.
- No assumed results were filled. Keep Stage 4 NO-GO until manual checks and blockers are resolved.

## WPC browser UI audit checkpoint (2026-12-17)
- Status: **PARTIAL — authenticated Admin UI inspected; no confirmed UI defect**. DOMShell connected to the existing logged-in WPC tab.
- Inspected Weekly Plan detail/list/create modal, Cycle Time & Capacity, Shift & Working Hours, Assy/Sub Assy queues, Rencana Collect, and Hasil Produksi.
- Weekly Plan preview showed demand 775, allocation 0, backlog 775, plus `SHIFT_CONFIG_INCOMPLETE`, `NO_ACTIVE_SHIFT`, and `CALENDAR_SOURCE`; visible warnings match the preview state and do not establish a UI bug.
- Create modal and result/collect screens showed no persistent interaction defect. Transient loading resolved during subsequent reads.
- Cycle Time figures require owner confirmation against approved values; provisional figures are not grounds for automatic edits. Leader role remains unavailable/unverified.
- No app/API mutation, UI fix, test/build, commit, or push. Screenshots are in `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-*-before.png`.
- Details and next checks: `docs/superpowers/handoffs/WPC-BROWSER-UI-AUDIT.md`. Continue read-only checks if needed; inspect Leader role when available.

## WPC browser UI audit continuation (2026-12-17)
- Inspected Inventory Overview, Stock Baseline, Production Buffer, Assy Store, Sub Assy Store, Mutasi Stok, and Antrian Supplier.
- Inspected Settings: Profile, Application Preferences, Notifications, Barcode & Printing, and Backup & Maintenance. No save, refresh, print, backup, cleanup, or other mutation action was taken.
- Inventory pages showed zero/unavailable stock or transient “Memuat data…” states. Supplier queue later resolved to 31 registered part numbers, one online scanner, and no pending scans. Notifications showed one Assy low-stock notice (39 pcs vs safety 47), consistent with its displayed rule.
- Preferences exposed appearance, locale, timezone, density, and start-page controls. Their values were not changed. Printer page showed one online Epson L360 and 26 Kanban configurations; no test print ran. Backup page showed no backup files; no backup or cleanup ran.
- Reports, Master Data, and User Management buttons remained `aria-expanded="false"` after clicks; no submenu appeared. Candidate only; source/handler not traced, so no defect claimed.
- Direct route checks reached five Reports pages, User List, Roles & Permissions, Device Management, and Master Model, Part Number, and BOM.
- NG Report and some other routes briefly exposed sparse AX trees before content rendered. `/master/machines` did not render its heading; `/master/stock-policy` opened a Chrome error page, blocking further checks in that tab.
- Master Location, Kanban Configuration, and Work Area remain uninspected. Responsive checks and screenshots for continuation pages remain outstanding.
- Opened separate tab for `/login`; authenticated browser redirected to `/` and retained Admin session. Leader login remains blocked; Admin session preserved.
- No code, API, database, config, or operational data changed. No app tests/builds, commit, or push. No new screenshots saved for this continuation.
- Full page notes: `docs/superpowers/handoffs/WPC-BROWSER-UI-AUDIT.md`.

## Weekly Plan Qty Collect UX (2026-12-17)
- Implemented date-specific Qty Collect using existing `WeeklyProductionPlanDay`; no schema change, migration, production write, or Stage 4 activation.
- Backend unit tests: 323/323. Frontend tests: 286/286. Backend/frontend typechecks and builds passed.
- Frontend build retains the existing `weeklyPlanApi.ts` mixed static/dynamic import warning.
- Guarded DB preflight stopped before connection because `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL` are unset. No DB test ran.
- Read-only API health GET returned 200; Weekly Plan GET returned 401 without an authenticated session. Configured frontend `http://127.0.0.1:5173/` refused connection.
- DOMShell inspection was blocked by its origin allow-list (`chatgpt.com` not allowed; only localhost and 127.0.0.1 allowed). No browser screenshots or visual checks were captured.
- No save, cancel, calculation, persistence, approval, release, commit, or push occurred. Browser UAT remains outstanding.
- Full notes: `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.

## Weekly Plan Qty Collect Follow-up (2026-12-17)
- Added a bounded scroll region for the Qty Collect grid, sticky column headers, sticky Part Number row headers, and sticky corner header.
- Added a regression assertion for the grid scroll bounds and sticky column headers.
- Fresh frontend tests: **287/287 passed**. Frontend typecheck and build passed; build retains the existing mixed-import warning for `weeklyPlanApi.ts`.
- PostgreSQL tests were not run. Browser retry at `http://localhost:5174/production/weekly-plan` remains blocked by DOMShell origin validation (`chatgpt.com` not allowed; only `localhost` and `127.0.0.1` allowed).
- No visual/responsive verification, DB/API mutation, save, calculation, persistence, approval, release, commit, or push occurred.
- Detailed notes: `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.

## Weekly Preview Shift/Box Update — 2026-12-18
- Implemented fixed-collect-date allocation, weekly shift PCS balancing, indivisible capacity-bound Kanban, default full boxes, and explicit preview-only partial-box opt-in.
- Preview now uses current `ProductionPart.packaging` and current Master Data Cycle Time; missing/invalid values remain `MASTER_DATA_MISSING` and demand remains backlog.
- Removed only `CYCLE_TIMES_PROVISIONAL`. `STAGE4_OPERATIONS_DISABLED` remains a readiness blocker; persistence, approval, and release gates remain closed.
- Results expose full/partial box counts and a scoped 3/2/1-column summary-card grid. Partial-box option scope is one preview calculation, not persisted plan state.
- Before: audit preview had 168 demand, 168 Shift 1, 0 Shift 2, 0 backlog, and moved 13 PCS across dates. After: unit tests prove per-date conservation and 50:50 weekly shift balancing when feasible; live after-preview output is pending browser verification.
- Fresh checks: backend unit tests 334/334; frontend tests 298/298; backend/frontend builds and frontend typecheck passed. Guarded weekly-plan DB tests passed 23/23 on `wpc_test_20261212/public`; read-only Cycle Time report confirmed 57/57/56/57/58 seconds and packaging 39/39/25/25/35.
- Browser check blocked: `http://127.0.0.1:5173/` refused connection. No preview screenshot or live post-change counts captured. No plan persisted, approved, or released.

## Tindak lanjut penataan struktur — 22 Desember 2026

- Pakai [indeks dokumentasi](docs/README.md) untuk lokasi file baru dan [AGENTS.md](AGENTS.md) untuk gerbang setelah commit.
- Tentukan penanganan skrip lama yang tercatat di [peta perpindahan](docs/arsitektur/peta-perpindahan-file.md#pemindahan-yang-ditunda) sebelum memindahkannya.
- Workbook berada di `data/komposisi_robot_g.xlsx`; nama yang dicari seed tetap `KOMPOSISI RB.G.xlsx`.
