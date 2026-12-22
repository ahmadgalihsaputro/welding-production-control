# Struktur dan Dokumentasi Welding Production Control

Inventaris workspace WPC. Revisi struktur: 22 Desember 2026. Dokumen ini menjelaskan fungsi folder, modul, konfigurasi, dan dokumen terkait. Daftar mencakup perubahan lokal yang sudah ada di workspace. File sejenis seperti tes, migrasi, dan tangkapan layar dikelompokkan berdasarkan fungsinya.

## Peta folder tingkat atas

| Folder | Isi |
|---|---|
| [`frontend/`](../../frontend/) | Tampilan aplikasi dan tes frontend. |
| [`backend/`](../../backend/) | Layanan, database, tes, dan skrip pendukung. |
| [`docs/`](../) | Indeks, arsitektur, riwayat pekerjaan, dan bukti pengujian. |
| [`data/`](../../data/) | Workbook komposisi Robot G. |
| [`_archive/`](../../_archive/) | Catatan arsip dan berkas yang menunggu keputusan. |
| [`tmp/`](../../tmp/) | Lokasi sementara yang masih berisi skrip pemeriksaan lama. |

Lihat [peta perpindahan file](peta-perpindahan-file.md) untuk mencari nama atau lokasi lama.

## 1. Gambaran aplikasi

WPC mendukung operasi produksi welding: perencanaan, antrean operator, scan QR/Kanban, cetak label, pencatatan hasil produksi dan NG, pemantauan stok, serta pelaporan.

| Lapisan | Lokasi | Fungsi |
|---|---|---|
| Antarmuka | [`frontend/`](../../frontend/) | React, TypeScript, React Router, Vite, dan CSS. Menampilkan halaman sesuai peran pengguna. |
| API dan aturan bisnis | [`backend/`](../../backend/) | Node.js, TypeScript, Express, Zod, dan Prisma. Menangani autentikasi, validasi, workflow produksi, dan penyimpanan. |
| Database | [`backend/prisma/`](../../backend/prisma/) | PostgreSQL. Workspace utama memakai database `wpc`, schema `public`. |
| Referensi dan bukti QA | [`docs/`](../) | Spesifikasi, rencana implementasi, audit, handoff, dan bukti pengujian. |

**Layanan lokal yang merespons saat penyusunan:** frontend `http://127.0.0.1:5173/` dan backend `http://127.0.0.1:4000/api` melalui `/api/health`. Frontend memakai `/api` sebagai alamat API bawaan. Proxy Vite meneruskannya ke backend lokal; konfigurasi bawaan server pengembangan Vite menetapkan port `5174`.

**Alur utama:**

- Admin mengelola data master, kalender, shift, pengguna, perangkat, dan Weekly Production Plan. Mesin perencanaan memakai permintaan collect, data part dan packaging, kalender, kapasitas, serta data shift untuk menghitung kebutuhan produksi.
- Antrean produksi menghubungkan jadwal dengan operator dan proses cetak Kanban. Backend menerapkan batas peran, area, shift, dan skill yang relevan.
- Scan HID di browser atau scan melalui API masuk ke alur pemrosesan backend. Hasilnya dapat memperbarui antrean, pergerakan stok, dan status dashboard sesuai jenis scan.
- Transaksi stok dicatat di ledger. Hasil produksi, NG, penggunaan material, inventori, dan riwayat transaksi tersedia di modul laporan.

## 2. Isi root proyek

| Path | Keterangan |
|---|---|
| [`README.md`](../../README.md), [`AGENTS.md`](../../AGENTS.md) | Pintasan untuk pengguna baru dan aturan kerja proyek. |
| [`docs/arsitektur/struktur-proyek.md`](struktur-proyek.md) | Peta proyek dan indeks dokumentasi ini. |
| [`frontend/`](../../frontend/), [`backend/`](../../backend/), [`docs/`](../) | Antarmuka, layanan API, serta dokumentasi dan bukti QA. |
| [`package.json`](../../package.json), [`package-lock.json`](../../package-lock.json) | Dependensi dan lockfile npm tingkat root. Frontend dan backend punya manifest serta lockfile sendiri. |
| [`.gitignore`](../../.gitignore) | Aturan pengecualian Git, termasuk `.env` aktual, dependensi terpasang, build, log, dump, dan profil browser QA. |
| [`.superpowers/sdd/`](../../.superpowers/sdd/) | Catatan kerja: progres conformance P1–P3 dan laporan pemrosesan scan realtime. |
| `.git/`, `node_modules/` | Metadata Git lokal dan dependensi npm yang terpasang di root. |
| `audit.log` | Log audit lokal. |
| [`tmp/check-db.mjs`](../../tmp/check-db.mjs) | Skrip pemeriksaan database yang tersimpan di area kerja sementara proyek. |
| [`backend/scripts/sql/check_cal.sql`](../../backend/scripts/sql/check_cal.sql), [`check_seq.sql`](../../backend/scripts/sql/check_seq.sql), [`check_shift.sql`](../../backend/scripts/sql/check_shift.sql) | Skrip pemeriksaan kalender, sequence, dan shift. |
| [`backend/scripts/sql/check_parts.sql`](../../backend/scripts/sql/check_parts.sql), [`check_parts2.sql`](../../backend/scripts/sql/check_parts2.sql), [`check_parts3.sql`](../../backend/scripts/sql/check_parts3.sql), [`check_parts4.sql`](../../backend/scripts/sql/check_parts4.sql) | Kumpulan skrip pemeriksaan data part. |
| [`data/komposisi_robot_g.xlsx`](../../data/komposisi_robot_g.xlsx) | Workbook komposisi Robot G. Skrip seed masih mencari `KOMPOSISI RB.G.xlsx`, nama yang dikecualikan oleh `.gitignore` baris 16. |
| [`docs/arsitektur/wpc-erd.dbml`](wpc-erd.dbml) | Diagram model dan relasi data. Skema model backend ada di Prisma. |
| `frontend-build.txt`, `repomix-output.xml` | Artefak catatan build frontend dan ekspor isi repo. Salinan lokal tetap ada; Git mengabaikan kedua file. |

### Dokumen utama dan arsip versi dari root

| Dokumen | Keterangan |
|---|---|
| [`PRD.md`](../../PRD.md) | Tujuan produk, peran, modul, workflow, model data, dan kriteria penerimaan WPC. |
| [`PROGRESS.md`](../../PROGRESS.md) | Catatan progres dan status pengamanan perubahan. |
| [`NEXT-STEP.md`](../../NEXT-STEP.md) | Catatan pekerjaan lanjutan di tingkat proyek. |
| [`STAGE4-APPROVAL-RELEASE-BACKEND-DESIGN.md`](../riwayat/weekly-plan/STAGE4-APPROVAL-RELEASE-BACKEND-DESIGN.md) | Desain backend untuk persetujuan dan rilis antrean. |
| [`STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md`](../riwayat/weekly-plan/versi-dari-root/STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md) | Laporan implementasi persetujuan dan rilis. |
| [`STAGE4-APPROVAL-RELEASE-VERIFICATION.md`](../riwayat/weekly-plan/versi-dari-root/STAGE4-APPROVAL-RELEASE-VERIFICATION.md) | Hasil verifikasi persetujuan dan rilis Stage 4. |
| [`STAGE4-CONFIGURATION-INTEGRATION-REPORT.md`](../riwayat/weekly-plan/STAGE4-CONFIGURATION-INTEGRATION-REPORT.md) | Laporan integrasi konfigurasi dengan perencanaan. |
| [`STAGE4-CONFIGURATION-REGRESSION-REPORT.md`](../riwayat/weekly-plan/STAGE4-CONFIGURATION-REGRESSION-REPORT.md) | Laporan regresi konfigurasi Stage 4. |
| [`STAGE4-OPERATIONAL-READINESS-AUDIT.md`](../riwayat/weekly-plan/STAGE4-OPERATIONAL-READINESS-AUDIT.md) | Audit kesiapan operasional Stage 4. |
| [`WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`](../riwayat/weekly-plan/versi-dari-root/WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md) | Catatan perbaikan UX Weekly Plan Qty Collect. |

## 3. Frontend

| Path di `frontend/` | Keterangan |
|---|---|
| [`README.md`](../../frontend/README.md) | Panduan frontend: setup, teknologi, rute, daftar fitur, dan integrasi. |
| [`index.html`](../../frontend/index.html), [`src/main.tsx`](../../frontend/src/main.tsx), [`src/App.tsx`](../../frontend/src/App.tsx) | Halaman awal HTML, titik masuk React, susunan provider, dan rute aplikasi. |
| [`vite.config.ts`](../../frontend/vite.config.ts) | Plugin React, dev server, dan proxy `/api` untuk mode dev maupun preview. |
| [`package.json`](../../frontend/package.json), [`package-lock.json`](../../frontend/package-lock.json) | Dependensi dan skrip dev, build, preview, typecheck, serta tes frontend. Runner tes memakai `tsx` dari dependensi backend. |
| [`tsconfig.json`](../../frontend/tsconfig.json), [`tsconfig.app.json`](../../frontend/tsconfig.app.json), [`tsconfig.node.json`](../../frontend/tsconfig.node.json) | Susunan konfigurasi TypeScript untuk aplikasi dan tooling Vite. |
| [`.env.example`](../../frontend/.env.example), [`.gitignore`](../../frontend/.gitignore) | Contoh konfigurasi URL API dan aturan pengecualian file frontend. |
| [`public/`](../../frontend/public/), [`src/assets/`](../../frontend/src/assets/) | Aset statis publik, logo ASKA, ikon welding, dan ikon api. |
| [`src/config/access.ts`](../../frontend/src/config/access.ts) | Aturan akses halaman berdasarkan peran. |
| [`src/contexts/`](../../frontend/src/contexts/) | State bersama untuk login, preferensi, tema, dialog konfirmasi, konfigurasi shift, dan antrean. |
| [`src/data/`](../../frontend/src/data/) | Definisi menu, mock, akun contoh, data lini, dan data pendukung BOM, komposisi Robot G, produksi, shift, serta area kerja. |
| [`src/hooks/`](../../frontend/src/hooks/) | Penerimaan scan global, respons terhadap ukuran layar, dan deteksi klik di luar elemen. |
| [`src/styles/`](../../frontend/src/styles/) | `index.css` sebagai penggabung style; `tokens.css` untuk token tema; `layout.css`, `components.css`, dan `pages.css` untuk tampilan. |
| [`src/types/index.ts`](../../frontend/src/types/index.ts) | Tipe data frontend untuk API dan domain WPC. |
| [`tests/`](../../frontend/tests/) | Tes Weekly Plan, rute dan menu, dashboard realtime, scanner, antrean, shift, Kanban, cetak, stok, dan laporan. |
| [`docs/bukti-qa/frontend-screenshots/`](../bukti-qa/frontend-screenshots/) | Bukti visual login, dashboard terang/gelap, master data, laporan NG, dan tampilan mobile. |
| `dist/`, `node_modules/`, `*.tsbuildinfo`, `frontend.log` | Hasil build, dependensi terpasang, cache kompilasi TypeScript, dan log lokal. |

### Halaman pengguna

Path di bawah relatif ke [`frontend/src/pages/`](../../frontend/src/pages/).

| Folder/file | Isi dan fungsi |
|---|---|
| `auth/` | `LoginPage.tsx`: masuk ke aplikasi. |
| `dashboard/` | `DashboardPage.tsx`: indikator kinerja, status antrean, dan aktivitas scan. |
| `production/` | `AssyQueuePage.tsx`, `SubAssyQueuePage.tsx`, dan `ProductionQueuePage.tsx` untuk antrean; `CollectPlanPage.tsx` untuk collect plan; `ProductionResultsPage.tsx` untuk hasil produksi. |
| `production/` — Weekly Plan | `WeeklyPlanListPage.tsx` untuk daftar, `WeeklyPlanFormPage.tsx` untuk buat/edit, `WeeklyPlanDetailPage.tsx` untuk detail dan tindakan, serta `WeeklyPlanShiftCards.tsx` untuk ringkasan per shift. Rute utamanya `/production/weekly-plan`. |
| `material/` | `SupplierQueuePage.tsx`: antrean permintaan material supplier. |
| `inventory/` | `StockOverviewPage.tsx`, `StockBaselinePage.tsx`, `StockLedgerPage.tsx`, `ProductionBufferPage.tsx`, `AssyStorePage.tsx`, dan `SubAssyStorePage.tsx`: stok, baseline, ledger, buffer, dan lokasi penyimpanan. |
| `master/` | Halaman Models, Parts, BOM, Cycle Time, Machines, Stock Policy, Locations, Shifts, Kanban Config, dan Work Areas. |
| `reports/` | Laporan produksi, inventory, penggunaan material, NG, dan transaksi. |
| `users/` | Daftar pengguna, role/permission, serta perangkat scanner dan printer. |
| `settings/` | Profil, preferensi, kalender produksi, notifikasi, pengaturan cetak, dan backup. |
| `tools/` | `ScannerSimulatorPage.tsx`: alat simulasi input scanner. |
| `NotFoundPage.tsx` | Halaman rute yang tidak dikenal. |

### Komponen dan integrasi

| Path di `frontend/src/` | Keterangan |
|---|---|
| `components/auth/`, `components/brand/` | Layout login dan komponen logo. |
| `components/layout/` | Shell aplikasi, sidebar, topbar, tab modul, indikator koneksi, dan penjaga login/peran. |
| `components/charts/` | Grafik area, bar, donat, radial gauge, sparkline, dan helper grafik. |
| `components/dashboard/`, `components/scanner/` | Status antrean scan dan panel diagnostik scanner. |
| `components/ui/` | Komponen yang dipakai ulang: tombol, tabel, field, dialog, badge, toast, tab, kartu, dan preview label Kanban. |
| `lib/api.ts`, `lib/*Api.ts` | Client HTTP dasar dan akses per modul: dashboard, inventory, master, notifikasi, cetak, produksi, laporan, settings, simulator, dan Weekly Plan. |
| `lib/weeklyPlan*`, `lib/*View.ts`, `lib/queueScheduleRefresh.ts` | State form, grid, history, gate UAT, refresh antrean setelah perubahan jadwal, serta penyajian alokasi harian, part/shift, data tersimpan, approval, dan release. |
| `lib/scanner*`, `lib/scan*`, `lib/barcodeDetector.ts`, `lib/dashboardScanState.ts` | HID, diagnostik, snapshot input, pembacaan barcode, notifikasi scan, deduplikasi, idempotensi, stream, dan state scan dashboard. |
| `lib/kanban*`, `lib/stockBaseline.ts`, `lib/utils.ts` | QR/barcode, ukuran dan layout gambar label, validasi baseline stok, dan fungsi umum. |

## 4. Backend

| Path di `backend/` | Keterangan |
|---|---|
| [`README.md`](../../backend/README.md) | Panduan setup backend, workbooks, API, dan skrip. |
| [`docs/riwayat/audit/AUDIT_REPORT.md`](../riwayat/audit/AUDIT_REPORT.md) | Laporan audit database dan master data. |
| [`src/server.ts`](../../backend/src/server.ts), [`src/app.ts`](../../backend/src/app.ts) | Startup server, registrasi middleware dan rute API, serta endpoint health check. |
| [`src/config/env.ts`](../../backend/src/config/env.ts) | Membaca environment proses dan `.env`, menetapkan default, serta memvalidasi variabel wajib. |
| [`src/middleware/`](../../backend/src/middleware/) | Autentikasi, otorisasi, autentikasi scan, rate limiting, penanganan error, dan gate operasi Stage 4. |
| [`src/services/productionPlanning.service.ts`](../../backend/src/services/productionPlanning.service.ts) | Orkestrasi perhitungan alokasi produksi dan penyimpanan hasil. |
| [`src/lib/`](../../backend/src/lib/) | Fungsi domain untuk perencanaan, antrean, scan, cetak, stok, kalender, shift, dan helper infrastruktur. |
| [`src/demo/`](../../backend/src/demo/), [`src/uat/`](../../backend/src/uat/) | Server dan fixture demo Stage 4; runtime untuk UAT, validasi target DB test, waktu tetap, akun admin UAT, dan printer stub. Keduanya merupakan perangkat uji. |
| [`src/verify-cycle-times-readonly.mjs`](../../backend/src/verify-cycle-times-readonly.mjs) | Pemeriksaan cycle time yang memakai target baca saja. |
| [`prisma/schema.prisma`](../../backend/prisma/schema.prisma), [`prisma/migrations/`](../../backend/prisma/migrations/) | Definisi model PostgreSQL dan riwayat perubahan skema. Mencakup inisialisasi, master data, scan, stok, printer, antrean, dan Weekly Plan. Keberadaan migrasi di repo tidak menunjukkan status penerapannya pada database. |
| [`prisma/seed.ts`](../../backend/prisma/seed.ts) | Pengisian awal data serta sinkronisasi data dari workbook Robot G. |
| [`tests/unit/`](../../backend/tests/unit/), [`tests/db/`](../../backend/tests/db/), [`tests/helpers/`](../../backend/tests/helpers/) | Unit test, tes integrasi DB/HTTP, serta fixture, bootstrap, dan pemeriksaan target DB tes. `tests/debug-prisma.ts` adalah alat debug Prisma. |
| [`package.json`](../../backend/package.json), [`package-lock.json`](../../backend/package-lock.json), [`tsconfig.json`](../../backend/tsconfig.json) | Dependensi, skrip server, build, Prisma, dan tes, serta konfigurasi TypeScript. |
| [`.env.example`](../../backend/.env.example), `.env`, [`.gitignore`](../../backend/.gitignore) | Contoh konfigurasi, konfigurasi lokal aktif, dan aturan pengecualian Git. |
| [`scripts/audit/`](../../backend/scripts/audit/), [`scripts/check/`](../../backend/scripts/check/), [`scripts/verify/`](../../backend/scripts/verify/) | Alat pemeriksaan database, BOM, stok, kalender, shift, pengguna, kaitan data, seed, dan Stage 4. |
| [`scripts/fix-data/`](../../backend/scripts/fix-data/) | Utilitas yang dapat mengubah data: koreksi data, jadwal, shift, dan seed pengguna. |
| [`scripts/excel/`](../../backend/scripts/excel/), [`scripts/dev/`](../../backend/scripts/dev/) | Pembacaan workbook dan skrip PowerShell untuk percobaan tes/bootstrap/debug lokal. |
| [Skrip lama yang belum dipindah](peta-perpindahan-file.md#pemindahan-yang-ditunda) | Skrip yang masih berada di `backend/` atau `tmp/` karena pemeriksaan tipe belum lulus atau aturan commit belum bisa dipenuhi. |
| `backups/`, `dist/`, `node_modules/`, `tsconfig.tsbuildinfo`, `audit.log` | Dump database lokal, output build, dependensi, cache TypeScript, dan log audit. |

### Peta API

Rute dipasang di [`backend/src/app.ts`](../../backend/src/app.ts). File modul berada di [`backend/src/routes/`](../../backend/src/routes/).

| Rute dasar | Modul | Fungsi |
|---|---|---|
| `/api/health` | `app.ts` | Status layanan HTTP. |
| `/api/auth` | `auth.ts` | Login, identitas pengguna aktif, profil, preferensi, dan penggantian kata sandi. |
| `/api/users` | `users.ts` | Pengguna, peran, area, skill, serta pengelolaan perangkat dan pairing. |
| `/api/settings` | `settings.ts` | Konfigurasi aplikasi: kapasitas, kalender, notifikasi, cetak, dan backup. |
| `/api/dashboard` | `dashboard.ts` | Ringkasan operasional dashboard. |
| `/api/production` | `production.ts` | Permintaan produksi, antrean, jadwal, collect plan, hasil produksi, dan NG. |
| `/api/material` | `material.ts` | Permintaan material dan antrean supplier. |
| `/api/inventory` | `inventory.ts` | Stok, store, buffer, ledger, dan adjustment baseline. |
| `/api/scan` | `scan.ts` | Penerimaan scan, status pending, daftar perangkat, dan stream event. |
| `/api/master` | `master.ts` | Master model, part, BOM, routing/cycle time, mesin, shift, lokasi, Kanban, dan area. |
| `/api/report` | `report.ts` | Laporan produksi, inventory, penggunaan material, NG, dan transaksi. |
| `/api/printing` | `printing.ts` | Daftar printer, spool, test print, dan pemulihan status cetak. |
| `/api/weekly-plan` | `weeklyPlan.ts` | Daftar, detail, riwayat, draft, operator yang memenuhi syarat, perhitungan, jadwal, pembatalan, approval, dan release. Operasi tertentu memerlukan gate Stage 4. |

### Peta fungsi domain

Nama file di bawah relatif ke [`backend/src/lib/`](../../backend/src/lib/).

| Domain | File dan fungsi |
|---|---|
| Weekly Plan | `weeklyPlan.ts`, `weeklyPlanList.ts`, `weeklyPlanHistory.ts`, `weeklyPlanReleaseSnapshot.ts`, `weeklyPlanCreateIdempotency.ts`, `weeklyPlanQueueReconciliation.ts`: data dasar, daftar, riwayat, snapshot rilis, perlindungan pembuatan berulang, dan rekonsiliasi antrean. |
| Perencanaan, collect, dan shift | `productionPlanningCore.ts`, `productionCalendar.ts`, `collectPlan.ts`, `collectShift.ts`, `effectiveShift.ts`, `userShift.ts`, `workAreas.ts`: perhitungan, hari kerja, resolusi shift, dan area kerja. |
| Kanban dan antrean | `kanbanAllocation.ts`, `kanbanConfig.ts`, `kanbanMaster.ts`, `kanbanQtySync.ts`, `queue.ts`, `queueAccess.ts`, `queueLifecycle.ts`, `queuePrint.ts`: alokasi Kanban, sinkronisasi jumlah, akses, perubahan status, dan kaitan cetak. |
| Scan | `scan.ts`, `scanAccess.ts`, `scanEvents.ts`, `scanPending.ts`, `scanPrincipal.ts`, `scanProcess.ts`, `materialScan.ts`: identitas pengirim, validasi akses, pemrosesan, antrean pending, dan event. |
| Pencetakan | `printRecovery.ts`, `printRegistration.ts`, `printSpool.ts`, `printingSettings.ts`: pengaturan dan registrasi printer, spool, serta pemulihan. |
| Data dan infrastruktur | `stock.ts`, `ledgerReversal.ts`, `reportUsage.ts`, `backup.ts`, `prisma.ts`, `securityConfig.ts`: pergerakan stok, pembalikan ledger, penggunaan material, backup, koneksi Prisma, dan konfigurasi keamanan. |

### Kelompok data PostgreSQL

| Kelompok | Model utama di Prisma |
|---|---|
| Identitas dan perangkat | `User`, `WorkArea`, `UserWorkArea`, `UserPartSkill`, `Device`. |
| Master produksi | `ProductionModel`, `ProductionPart`, `BomComponent`, `Machine`, `Routing`, `ShiftConfig`, `InventoryLocation`, `KanbanConfig`, `KanbanPartConfig`. |
| Collect dan rencana mingguan | `CollectPlan`, `ScheduleItem`, `WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay`, `WeeklyPlanHistoryEvent`, `WeeklyPlanReleaseSlot`. |
| Permintaan, antrean, dan hasil | `ProductionRequest`, `MaterialRequest`, `QueueItem`, `QueuePrintJob`, `CompletedBox`, `ProductionShiftRecord`, `NgShiftRecord`, `KanbanScanEvent`. |
| Stok, pengaturan, dan audit | `StockItem`, `BufferItem`, `LedgerEntry`, `AppSetting`, `AuditLog`. |

## 5. Konfigurasi environment (`.env`)

`backend/.env` ada secara lokal dan dikecualikan dari Git. Repo menyediakan [`backend/.env.example`](../../backend/.env.example) dan [`frontend/.env.example`](../../frontend/.env.example). Saat inventaris dibuat, tidak ada `.env` aktif di root atau frontend. Tabel hanya memuat nama, fungsi, dan default yang berasal dari kode. Nilai kredensial tidak disalin.

| Variabel backend | Lokasi saat inventaris | Fungsi |
|---|---|---|
| `NODE_ENV` | `.env` dan `.env.example` | Mode Node.js; default kode `development`. |
| `PORT` | `.env` dan `.env.example` | Port HTTP backend; default `4000`. |
| `DATABASE_URL` | `.env` dan `.env.example` | URL PostgreSQL untuk Prisma. Wajib; dapat memuat kredensial dan parameter schema. |
| `JWT_SECRET` | `.env` dan `.env.example` | Material rahasia tanda tangan token JWT. Wajib. |
| `JWT_EXPIRES_IN` | `.env` dan `.env.example` | Masa berlaku access token; default `15m`. |
| `REFRESH_TOKEN_EXPIRES_IN` | `.env` dan `.env.example` | Konfigurasi masa berlaku refresh token, dengan default `7d`. Rute autentikasi saat ini belum memakainya. |
| `CORS_ORIGIN` | `.env` dan `.env.example` | Origin frontend yang diizinkan. Beberapa origin dapat dipisahkan dengan koma. Default kode `http://localhost:5173`. |
| `RATE_LIMIT` | `.env.example` | Pengaturan batas request dengan format `windowMs:max`; default 100 request dalam 900.000 milidetik. |
| `HOST` | Opsional di environment proses | Alamat bind backend; default `127.0.0.1`. |
| `STAGE4_OPERATIONS_ENABLED` | Opsional di environment proses | Gate untuk operasi Weekly Plan Stage 4 dan cabang workflow terkait. Pemeriksaan kode memerlukan nilai `true`. |
| `PG_DUMP_PATH` | Opsional di environment proses | Lokasi executable `pg_dump` untuk backup. |

| Variabel frontend | Lokasi/pemakai | Fungsi |
|---|---|---|
| `VITE_API_URL` | `.env.example`, client API, dan simulator | Alamat dasar API yang digunakan browser. Default `/api`. |
| `WPC_API_PROXY_TARGET` | Environment proses Vite | Backend tujuan proxy `/api`. Default `http://127.0.0.1:4000`. |
| `VITE_WPC_UAT_STAGE4` | Gate frontend Weekly Plan | Mengaktifkan alur UI UAT ketika bernilai `true` dan mode Vite adalah `uat`. |
| `MODE` | Variabel bawaan `import.meta.env` Vite | Mode build/runtime yang dibaca gate UI UAT. |

| Variabel khusus demo, tes, dan verifikasi | Fungsi |
|---|---|
| `WPC_STAGE4_DEMO_PORT` | Port demo Stage 4. |
| `WPC_TEST_DB`, `WPC_TEST_DATABASE_URL` | Penanda eksplisit dan target DB untuk harness tes/UAT. |
| `UAT_ADMIN_PASSWORD` | Kata sandi akun admin yang dibuat untuk UAT. |
| `WPC_UAT_NOW`, `WPC_UAT_PRINT_STUB_OUTCOME` | Waktu tetap dan hasil cetak simulasi untuk skenario UAT. |
| `WPC_VERIFY_CYCLE_TIME_READONLY`, `WPC_VERIFY_DATABASE_URL`, `WPC_VERIFY_PART_NUMBERS` | Penanda mode baca saja, alamat DB, dan filter part untuk verifikasi cycle time. |
| `MOCK_API_PORT`, `WPC_QA_RESPONSIVE_FIXTURE`, `WPC_QA_TOPBAR_LINE` | Port Mock API Stage 4 dan pengaturan fixture browser untuk layout responsif dan label lini. |

## 6. Isi `docs/`

Periksa tanggal dan tujuan dokumen saat membaca audit, handoff, atau bukti QA. Dokumen tersebut mencatat kondisi pada saat pengerjaan. Untuk perilaku workspace sekarang, utamakan rute, konfigurasi, dan skema yang dirujuk di atas.

### Desain scanner, audit, dan bukti QA

| Path | Isi |
|---|---|
| [`docs/arsitektur/scanner-agent-design.md`](scanner-agent-design.md) | Rancangan bertahap scanner agent: kontrak data, perangkat, pemberian akses, idempotensi, shift, dan strategi uji. |
| [`docs/riwayat/audit/WPC-FULL-SYSTEM-AUDIT.md`](../riwayat/audit/WPC-FULL-SYSTEM-AUDIT.md) | Audit lintas modul WPC. |
| [`docs/bukti-qa/stage4-phase1-2/`](../bukti-qa/stage4-phase1-2/) | [Panduan QA UI Stage 4](../bukti-qa/stage4-phase1-2/README.md), mock API, driver QA, tangkapan layar, dan hasil JSON dari beberapa fase. |
| [`docs/bukti-qa/weekly-preview-20261218/`](../bukti-qa/weekly-preview-20261218/) | Tangkapan layar preview full box dan partial box pada beberapa ukuran layar. |
| [`docs/bukti-qa/weekly-schedule-responsive-20261220/`](../bukti-qa/weekly-schedule-responsive-20261220/) | [Bukti QA browser](../bukti-qa/weekly-schedule-responsive-20261220/task-6-evidence.md) dan tangkapan layar list, form, detail, picker, tema, serta skala teks. |
| [`docs/bukti-qa/weekly-schedule-uat-20261220/`](../bukti-qa/weekly-schedule-uat-20261220/) | Driver UAT dan pendukungnya, hasil `evidence.json`, dan tangkapan layar skenario Admin, Leader, antrean, dan cetak operator. |
| [`docs/riwayat/laporan/2026-11-23-kanban-preview-and-direct-print.md`](../riwayat/laporan/2026-11-23-kanban-preview-and-direct-print.md) | Verifikasi preview Kanban dan direct print. |
| [`docs/riwayat/laporan/screenshots/`](../riwayat/laporan/screenshots/) | Bukti cetak, preview label, registrasi, kalibrasi margin Epson, dan opsi ukuran thermal. |

### Handoff pekerjaan

Semua file bagian ini berada di [`docs/riwayat/serah-terima/`](../riwayat/serah-terima/).

| Dokumen | Isi |
|---|---|
| [`2026-11-21-wpc-audit-corrections-resume.md`](../riwayat/serah-terima/2026-11-21-wpc-audit-corrections-resume.md) | Titik lanjut koreksi audit WPC. |
| [`2026-12-01-collect-plan-auto-queue-resume.md`](../riwayat/serah-terima/2026-12-01-collect-plan-auto-queue-resume.md) | Titik lanjut collect plan dan antrean otomatis. |
| [`2026-12-01-hid-plain-qr-all-parts.md`](../riwayat/serah-terima/2026-12-01-hid-plain-qr-all-parts.md) | Verifikasi QR polos dari HID untuk semua jenis part. |
| [`2026-12-02-plain-part-number-scan.md`](../riwayat/serah-terima/2026-12-02-plain-part-number-scan.md) | Pemrosesan scan part number polos ke antrean. |
| [`2026-12-02-printer-device-separation.md`](../riwayat/serah-terima/2026-12-02-printer-device-separation.md) | Pemisahan perangkat printer dari perangkat scanner. |
| [`2026-12-02-stage1-3-report.md`](../riwayat/serah-terima/2026-12-02-stage1-3-report.md) | Laporan scanner tahap 1–3. |
| [`2026-12-03-grouped-kanban-printing-handoff.md`](../riwayat/serah-terima/2026-12-03-grouped-kanban-printing-handoff.md) | Serah terima cetak Kanban yang dikelompokkan. |
| [`2026-12-03-kanban-queue-printing-fix.md`](../riwayat/serah-terima/2026-12-03-kanban-queue-printing-fix.md) | Perbaikan cetak pada antrean Kanban. |
| [`2026-12-03-queue-print-final-status.md`](../riwayat/serah-terima/2026-12-03-queue-print-final-status.md) | Status akhir perbaikan cetak antrean. |
| [`2026-12-03-scanner-hid-intake-diagnostics.md`](../riwayat/serah-terima/2026-12-03-scanner-hid-intake-diagnostics.md) | Penerimaan input HID dan diagnostik scanner. |
| [`2026-12-03-wpc-operational-queue-handoff.md`](../riwayat/serah-terima/2026-12-03-wpc-operational-queue-handoff.md) | Catatan serah terima alur antrean operasional. |
| [`2026-12-04-integrated-queue-shift-notification-store-cycle-handoff.md`](../riwayat/serah-terima/2026-12-04-integrated-queue-shift-notification-store-cycle-handoff.md) | Integrasi antrean, shift, notifikasi, dan siklus stok store. |
| [`2026-12-04-queue-ui-shift-access-notification-handoff.md`](../riwayat/serah-terima/2026-12-04-queue-ui-shift-access-notification-handoff.md) | UI antrean, penentuan shift, akses, dan notifikasi. |
| [`2026-12-04-scan-allocation-stock-clean-ui-handoff.md`](../riwayat/serah-terima/2026-12-04-scan-allocation-stock-clean-ui-handoff.md) | Scan, alokasi, stok, direct print, dan perapian UI. |
| [`2026-12-WPC-HIGH-PRIORITY-FIXES.md`](../riwayat/serah-terima/2026-12-WPC-HIGH-PRIORITY-FIXES.md) | Perbaikan temuan prioritas tinggi H-01 sampai H-06. |
| [`WPC-BROWSER-UI-AUDIT.md`](../riwayat/serah-terima/WPC-BROWSER-UI-AUDIT.md) | Temuan audit UI browser. |
| [`WPC-WEEKLY-SCHEDULE-AUDIT.md`](../riwayat/serah-terima/WPC-WEEKLY-SCHEDULE-AUDIT.md) | Temuan audit Weekly Schedule dan tindak lanjut. |
| [`WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`](../riwayat/serah-terima/WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md) | Serah terima perbaikan UX Weekly Schedule. |

### Rencana implementasi

Semua file bagian ini berada di [`docs/riwayat/rencana/`](../riwayat/rencana/). Tanggal pada nama file menunjukkan urutan pekerjaan.

| Dokumen | Isi |
|---|---|
| [`2026-11-21-wpc-audit-corrections.md`](../riwayat/rencana/2026-11-21-wpc-audit-corrections.md) | Koreksi hasil audit WPC. |
| [`2026-11-21-wpc-p1-p3-conformance.md`](../riwayat/rencana/2026-11-21-wpc-p1-p3-conformance.md) | Penyesuaian workflow P1–P3. |
| [`2026-11-23-kanban-preview-and-direct-print.md`](../riwayat/rencana/2026-11-23-kanban-preview-and-direct-print.md) | Preview label dan cetak langsung. |
| [`2026-11-23-printer-registration-and-label-size.md`](../riwayat/rencana/2026-11-23-printer-registration-and-label-size.md) | Registrasi printer dan ukuran label. |
| [`2026-11-24-a4-four-up-labels.md`](../riwayat/rencana/2026-11-24-a4-four-up-labels.md) | Empat label per lembar A4. |
| [`2026-11-24-test-print-and-preview-parity.md`](../riwayat/rencana/2026-11-24-test-print-and-preview-parity.md) | Uji cetak dan kesesuaian preview dengan hasil cetak. |
| [`2026-11-24-thermal-label-size-options.md`](../riwayat/rencana/2026-11-24-thermal-label-size-options.md) | Opsi ukuran label thermal. |
| [`2026-11-25-kanban-visual-layout-editor.md`](../riwayat/rencana/2026-11-25-kanban-visual-layout-editor.md) | Editor visual tata letak label. |
| [`2026-11-26-kanban-label-redesign.md`](../riwayat/rencana/2026-11-26-kanban-label-redesign.md) | Perancangan ulang cetakan label Kanban. |
| [`2026-11-26-kanban-qr-part-number-only.md`](../riwayat/rencana/2026-11-26-kanban-qr-part-number-only.md) | Penyederhanaan isi QR menjadi part number. |
| [`2026-11-27-admin-transaction-delete.md`](../riwayat/rencana/2026-11-27-admin-transaction-delete.md) | Penghapusan transaksi oleh Admin. |
| [`2026-11-27-central-scanner-hid-intake.md`](../riwayat/rencana/2026-11-27-central-scanner-hid-intake.md) | Penerimaan scanner HID terpusat. |
| [`2026-11-27-wireless-scanner-realtime-dashboard.md`](../riwayat/rencana/2026-11-27-wireless-scanner-realtime-dashboard.md) | Scanner nirkabel dan dashboard realtime. |
| [`2026-11-30-collect-plan-auto-queue.md`](../riwayat/rencana/2026-11-30-collect-plan-auto-queue.md) | Collect plan dan pembentukan antrean otomatis dari scan. |
| [`2026-12-01-hid-plain-qr-all-parts.md`](../riwayat/rencana/2026-12-01-hid-plain-qr-all-parts.md) | Dukungan QR polos melalui HID untuk semua jenis part. |
| [`2026-12-04-bom-unified-management.md`](../riwayat/rencana/2026-12-04-bom-unified-management.md) | Penyatuan pengelolaan BOM Assy dan Sub Assy. |
| [`2026-12-04-integrated-queue-shift-notification-store-cycle.md`](../riwayat/rencana/2026-12-04-integrated-queue-shift-notification-store-cycle.md) | Perbaikan terpadu antrean, UI kartu, akses, shift, notifikasi, dan stok. |
| [`2026-12-12-stage4-demo-sample.md`](../riwayat/rencana/2026-12-12-stage4-demo-sample.md) | Skenario demo Stage 4. |
| [`2026-12-17-weekly-plan-qty-collect.md`](../riwayat/rencana/2026-12-17-weekly-plan-qty-collect.md) | Perubahan form dan alur Qty Collect mingguan. |
| [`2026-12-18-stage4-test-simulation.md`](../riwayat/rencana/2026-12-18-stage4-test-simulation.md) | Skenario simulasi pengujian Stage 4. |
| [`2026-12-18-weekly-plan-historical-qty.md`](../riwayat/rencana/2026-12-18-weekly-plan-historical-qty.md) | Pelestarian angka Qty Collect historis. |
| [`2026-12-18-weekly-preview-shift-box.md`](../riwayat/rencana/2026-12-18-weekly-preview-shift-box.md) | Aturan shift dan box pada preview. |
| [`2026-12-18-weekly-schedule-33-line-backend-expansion.md`](../riwayat/rencana/2026-12-18-weekly-schedule-33-line-backend-expansion.md) | Rencana perluasan backend Weekly Schedule lintas lini produksi. |
| [`2026-12-18-weekly-schedule-uat-runtime.md`](../riwayat/rencana/2026-12-18-weekly-schedule-uat-runtime.md) | Runtime untuk UAT Weekly Schedule. |
| [`2026-12-18-weekly-schedule-workspace-redesign.md`](../riwayat/rencana/2026-12-18-weekly-schedule-workspace-redesign.md) | Penataan ulang workspace Weekly Schedule. |
| [`2026-12-19-weekly-schedule-robot-g-pilot-tahap-1-5.md`](../riwayat/rencana/2026-12-19-weekly-schedule-robot-g-pilot-tahap-1-5.md) | Pilot Assy Robot G tahap 1–5. |
| [`2026-12-19-weekly-schedule-robot-g-pilot-tahap-1.md`](../riwayat/rencana/2026-12-19-weekly-schedule-robot-g-pilot-tahap-1.md) | Rincian tahap awal pilot Robot G. |
| [`2026-12-20-weekly-schedule-qty-collect-dan-antrean-assy.md`](../riwayat/rencana/2026-12-20-weekly-schedule-qty-collect-dan-antrean-assy.md) | Integrasi Qty Collect dan antrean Assy Robot G. |
| [`2026-12-20-weekly-schedule-remediasi-audit.md`](../riwayat/rencana/2026-12-20-weekly-schedule-remediasi-audit.md) | Perbaikan berdasarkan temuan audit Weekly Schedule. |
| [`2026-12-20-weekly-schedule-uat-ui-gate.md`](../riwayat/rencana/2026-12-20-weekly-schedule-uat-ui-gate.md) | Gate UI untuk skenario UAT Weekly Schedule. |
| [`2026-12-21-pemulihan-weekly-plan-dan-regresi-form.md`](../riwayat/rencana/2026-12-21-pemulihan-weekly-plan-dan-regresi-form.md) | Pemulihan Weekly Plan dan penanganan regresi form. |
| [`2026-12-21-perbaikan-audit-weekly-plan-antrean-operator.md`](../riwayat/rencana/2026-12-21-perbaikan-audit-weekly-plan-antrean-operator.md) | Perbaikan temuan audit Weekly Plan dan antrean operator. |
| [`2026-12-21-weekly-plan-siap-dan-antrean-operator.md`](../riwayat/rencana/2026-12-21-weekly-plan-siap-dan-antrean-operator.md) | Rencana alur Weekly Plan siap dan pembaruan antrean operator. |

### Spesifikasi dan desain

Semua file bagian ini berada di [`docs/riwayat/spesifikasi/`](../riwayat/spesifikasi/).

| Dokumen | Isi |
|---|---|
| [`2026-11-21-wpc-audit-corrections-design.md`](../riwayat/spesifikasi/2026-11-21-wpc-audit-corrections-design.md) | Desain koreksi audit WPC. |
| [`2026-11-21-wpc-p1-p3-conformance.md`](../riwayat/spesifikasi/2026-11-21-wpc-p1-p3-conformance.md) | Spesifikasi conformance P1–P3. |
| [`2026-11-23-kanban-preview-and-direct-print-design.md`](../riwayat/spesifikasi/2026-11-23-kanban-preview-and-direct-print-design.md) | Desain preview dan cetak langsung. |
| [`2026-11-23-printer-registration-and-label-size-design.md`](../riwayat/spesifikasi/2026-11-23-printer-registration-and-label-size-design.md) | Desain registrasi printer dan pengaturan ukuran label. |
| [`2026-11-24-a4-four-up-labels-design.md`](../riwayat/spesifikasi/2026-11-24-a4-four-up-labels-design.md) | Tata letak cetak empat label per A4 dan mode thermal. |
| [`2026-11-24-test-print-and-preview-parity-design.md`](../riwayat/spesifikasi/2026-11-24-test-print-and-preview-parity-design.md) | Desain uji cetak dan kesesuaian preview. |
| [`2026-11-24-thermal-label-size-options-design.md`](../riwayat/spesifikasi/2026-11-24-thermal-label-size-options-design.md) | Desain pilihan ukuran thermal. |
| [`2026-11-25-kanban-visual-layout-editor-design.md`](../riwayat/spesifikasi/2026-11-25-kanban-visual-layout-editor-design.md) | Desain editor visual label Kanban. |
| [`2026-11-26-kanban-label-redesign.md`](../riwayat/spesifikasi/2026-11-26-kanban-label-redesign.md) | Desain ulang bentuk label. |
| [`2026-11-26-kanban-qr-part-number-only-design.md`](../riwayat/spesifikasi/2026-11-26-kanban-qr-part-number-only-design.md) | Desain payload QR berisi part number. |
| [`2026-11-27-admin-transaction-delete-design.md`](../riwayat/spesifikasi/2026-11-27-admin-transaction-delete-design.md) | Desain penghapusan riwayat transaksi oleh Admin. |
| [`2026-11-27-central-scanner-hid-intake-design.md`](../riwayat/spesifikasi/2026-11-27-central-scanner-hid-intake-design.md) | Desain penerimaan input HID melalui Device Management. |
| [`2026-11-27-wireless-scanner-realtime-dashboard-design.md`](../riwayat/spesifikasi/2026-11-27-wireless-scanner-realtime-dashboard-design.md) | Desain scanner wireless ke API dan dashboard realtime. |
| [`2026-11-30-collect-plan-auto-queue-design.md`](../riwayat/spesifikasi/2026-11-30-collect-plan-auto-queue-design.md) | Desain collect plan dan antrean otomatis. |
| [`2026-12-01-hid-plain-qr-all-parts-design.md`](../riwayat/spesifikasi/2026-12-01-hid-plain-qr-all-parts-design.md) | Desain QR polos untuk semua kategori part. |
| [`2026-12-17-weekly-plan-qty-collect-ux-design.md`](../riwayat/spesifikasi/2026-12-17-weekly-plan-qty-collect-ux-design.md) | Desain UX Qty Collect. |
| [`2026-12-18-stage4-test-simulation-design.md`](../riwayat/spesifikasi/2026-12-18-stage4-test-simulation-design.md) | Desain simulasi Stage 4. |
| [`2026-12-18-weekly-plan-historical-qty-design.md`](../riwayat/spesifikasi/2026-12-18-weekly-plan-historical-qty-design.md) | Desain penyimpanan Qty Collect historis. |
| [`2026-12-18-weekly-schedule-uat-runtime-design.md`](../riwayat/spesifikasi/2026-12-18-weekly-schedule-uat-runtime-design.md) | Desain runtime UAT Weekly Schedule. |
| [`2026-12-19-weekly-schedule-order-box-shift-balance-design.md`](../riwayat/spesifikasi/2026-12-19-weekly-schedule-order-box-shift-balance-design.md) | Logika distribusi order, packaging, dan keseimbangan shift. |
| [`2026-12-19-weekly-schedule-robot-g-pilot-design.md`](../riwayat/spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md) | Desain pilot Assy Robot G. |
| [`2026-12-19-weekly-schedule-ui-findings.md`](../riwayat/spesifikasi/2026-12-19-weekly-schedule-ui-findings.md) | Temuan UI Weekly Schedule. |
| [`2026-12-19-weekly-schedule-warning-audit.md`](../riwayat/spesifikasi/2026-12-19-weekly-schedule-warning-audit.md) | Audit pesan peringatan dan bahasa Weekly Schedule. |
| [`2026-12-20-weekly-schedule-uat-ui-gate-design.md`](../riwayat/spesifikasi/2026-12-20-weekly-schedule-uat-ui-gate-design.md) | Desain gate UI untuk UAT. |

### Arsip khusus Weekly Production Planning

Semua file bagian ini berada di [`docs/riwayat/weekly-plan/`](../riwayat/weekly-plan/).

| Dokumen | Isi |
|---|---|
| [`README.md`](../riwayat/weekly-plan/README.md) | Tujuan, ruang lingkup Assy, tahap pekerjaan, dan arsitektur perencanaan. |
| [`CHANGELOG.md`](../riwayat/weekly-plan/CHANGELOG.md) | Catatan perubahan rencana produksi mingguan. |
| [`DECISIONS.md`](../riwayat/weekly-plan/DECISIONS.md) | Keputusan dan pertanyaan bisnis lintas tahap. |
| [`PROGRESS.md`](../riwayat/weekly-plan/PROGRESS.md) | Progres dan bukti penyelesaian tahap. |
| [`NEXT-STEP.md`](../riwayat/weekly-plan/NEXT-STEP.md) | Titik lanjutan pekerjaan Weekly Production Planning. |
| [`ROLLBACK.md`](../riwayat/weekly-plan/ROLLBACK.md) | Rencana pemulihan perubahan. |
| [`TEST-REPORT.md`](../riwayat/weekly-plan/TEST-REPORT.md) | Catatan pengujian perencanaan mingguan. |
| [`STAGE-0-BASELINE.md`](../riwayat/weekly-plan/STAGE-0-BASELINE.md) | Arsitektur, alur awal, dan kondisi pembanding. |
| [`STAGE-1-BUSINESS-RULES.md`](../riwayat/weekly-plan/STAGE-1-BUSINESS-RULES.md) | Aturan bisnis dan rancangan algoritma awal. |
| [`STEP-2.0-REVIEW.md`](../riwayat/weekly-plan/STEP-2.0-REVIEW.md) | Review awal baseline stok. |
| [`STAGE-2-FINAL-VERIFICATION-PLAN.md`](../riwayat/weekly-plan/STAGE-2-FINAL-VERIFICATION-PLAN.md) | Rencana verifikasi akhir baseline stok. |
| [`STAGE-3-REVIEW.md`](../riwayat/weekly-plan/STAGE-3-REVIEW.md) | Review tahap Weekly Customer Collect Plan. |
| [`STAGE-4-PRODUCTION-PLANNING-ENGINE.md`](../riwayat/weekly-plan/STAGE-4-PRODUCTION-PLANNING-ENGINE.md) | Desain mesin perencanaan produksi. |
| [`IMPLEMENTATION-PLAN-STAGE4.md`](../riwayat/weekly-plan/IMPLEMENTATION-PLAN-STAGE4.md) | Langkah implementasi mesin alokasi Kanban Stage 4. |
| [`STAGE4-APPROVAL-RELEASE-CHECKPOINT.md`](../riwayat/weekly-plan/STAGE4-APPROVAL-RELEASE-CHECKPOINT.md) | Titik status pengerjaan approval dan release. |
| [`STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md`](../riwayat/weekly-plan/STAGE4-APPROVAL-RELEASE-IMPLEMENTATION-REPORT.md) | Laporan implementasi approval/release di arsip Weekly Planning. |
| [`STAGE4-APPROVAL-RELEASE-VERIFICATION.md`](../riwayat/weekly-plan/STAGE4-APPROVAL-RELEASE-VERIFICATION.md) | Verifikasi HTTP approval dan release. |
| [`STAGE4-BACKEND-HARD-GATE-REPORT.md`](../riwayat/weekly-plan/STAGE4-BACKEND-HARD-GATE-REPORT.md) | Pembatas operasi Stage 4 dan koreksi konfigurasi. |
| [`STAGE4-BUSINESS-DECISION-PACK.md`](../riwayat/weekly-plan/STAGE4-BUSINESS-DECISION-PACK.md) | Paket keputusan bisnis untuk Stage 4. |
| [`STAGE4-CALENDAR-BROWSER-QA.md`](../riwayat/weekly-plan/STAGE4-CALENDAR-BROWSER-QA.md) | QA browser kalender produksi. |
| [`STAGE4-CALENDAR-READINESS-VERIFICATION.md`](../riwayat/weekly-plan/STAGE4-CALENDAR-READINESS-VERIFICATION.md) | Verifikasi kesiapan kalender. |
| [`STAGE4-CONFIGURATION-INTEGRATION-AUDIT.md`](../riwayat/weekly-plan/STAGE4-CONFIGURATION-INTEGRATION-AUDIT.md) | Audit sumber konfigurasi perencanaan. |
| [`STAGE4-DEMO-SAMPLE.md`](../riwayat/weekly-plan/STAGE4-DEMO-SAMPLE.md) | Data dan alur demo Stage 4. |
| [`STAGE4-FINAL-REGRESSION-REPORT.md`](../riwayat/weekly-plan/STAGE4-FINAL-REGRESSION-REPORT.md) | Laporan regresi akhir integrasi UI. |
| [`STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md`](../riwayat/weekly-plan/STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md) | Integrasi aksi approval/release di UI. |
| [`STAGE4-HTTP-E2E-VERIFICATION.md`](../riwayat/weekly-plan/STAGE4-HTTP-E2E-VERIFICATION.md) | Verifikasi penyimpanan hasil melalui HTTP end-to-end. |
| [`STAGE4-INTEGRATION-VERIFICATION.md`](../riwayat/weekly-plan/STAGE4-INTEGRATION-VERIFICATION.md) | Verifikasi integrasi frontend, backend, dan penyimpanan. |
| [`STAGE4-MANUAL-UAT-CHECKLIST.md`](../riwayat/weekly-plan/STAGE4-MANUAL-UAT-CHECKLIST.md) | Checklist uji penerimaan manual. |
| [`STAGE4-MIGRATION-RECONCILIATION-REPORT.md`](../riwayat/weekly-plan/STAGE4-MIGRATION-RECONCILIATION-REPORT.md) | Rekonsiliasi riwayat migrasi. |
| [`STAGE4-OPERATIONAL-READINESS-AUDIT-CHECKPOINT.md`](../riwayat/weekly-plan/STAGE4-OPERATIONAL-READINESS-AUDIT-CHECKPOINT.md) | Status temuan audit kesiapan operasional. |
| [`STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md`](../riwayat/weekly-plan/STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md) | Rencana perubahan `plannedQtyPcs`. |
| [`STAGE4-PLANNED-QTY-SEMANTICS.md`](../riwayat/weekly-plan/STAGE4-PLANNED-QTY-SEMANTICS.md) | Definisi `plannedQtyPcs` dan aturan pemakaiannya. |
| [`STAGE4-PLANNED-QTY-VERIFICATION.md`](../riwayat/weekly-plan/STAGE4-PLANNED-QTY-VERIFICATION.md) | Verifikasi perilaku `plannedQtyPcs`. |
| [`STAGE4-POSTGRESQL-APPROVAL-RELEASE-REPORT.md`](../riwayat/weekly-plan/STAGE4-POSTGRESQL-APPROVAL-RELEASE-REPORT.md) | Regresi approval/release pada PostgreSQL. |
| [`STAGE4-PRODUCTION-DEPLOYMENT-RUNBOOK.md`](../riwayat/weekly-plan/STAGE4-PRODUCTION-DEPLOYMENT-RUNBOOK.md) | Prosedur migrasi dan deployment produksi. |
| [`STAGE4-PRODUCTION-READONLY-AUDIT.md`](../riwayat/weekly-plan/STAGE4-PRODUCTION-READONLY-AUDIT.md), [`STAGE4-PRODUCTION-READONLY-AUDIT.sql`](../riwayat/weekly-plan/STAGE4-PRODUCTION-READONLY-AUDIT.sql) | Penjelasan paket audit baca saja dan skrip SQL pendamping. |
| [`STAGE4-PRODUCTION-RECONCILIATION-PLAN.md`](../riwayat/weekly-plan/STAGE4-PRODUCTION-RECONCILIATION-PLAN.md) | Rencana rekonsiliasi dan kesiapan konfigurasi produksi. |
| [`STAGE4-PRODUCTION-UI-INTEGRATION-PLAN.md`](../riwayat/weekly-plan/STAGE4-PRODUCTION-UI-INTEGRATION-PLAN.md) | Rencana integrasi workflow produksi ke UI. |
| [`STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md`](../riwayat/weekly-plan/STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md) | Laporan penguatan penomoran antrean. |
| [`STAGE4-READINESS-AUDIT.md`](../riwayat/weekly-plan/STAGE4-READINESS-AUDIT.md) | Audit kesiapan aturan dan data bisnis. |
| [`STAGE4-TEST-HARNESS-SAFETY-REPORT.md`](../riwayat/weekly-plan/STAGE4-TEST-HARNESS-SAFETY-REPORT.md) | Isolasi harness PostgreSQL dan pembersihan fixture. |
| [`STAGE4-USER-DECISIONS.md`](../riwayat/weekly-plan/STAGE4-USER-DECISIONS.md) | Lembar keputusan pengguna untuk Stage 4. |

### Catatan pelaksanaan di luar `docs/`

- [`.superpowers/sdd/2026-11-21-wpc-p1-p3-conformance/progress.md`](../../.superpowers/sdd/2026-11-21-wpc-p1-p3-conformance/progress.md): jurnal pelaksanaan koreksi audit.
- [`.superpowers/sdd/2026-11-27-wireless-scanner-realtime-dashboard/task-3-report.md`](../../.superpowers/sdd/2026-11-27-wireless-scanner-realtime-dashboard/task-3-report.md): laporan pemroses scan bersama dan publikasi event setelah transaksi berhasil.
