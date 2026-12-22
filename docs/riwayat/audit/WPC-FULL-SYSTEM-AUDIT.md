# WPC Full System Audit

Tanggal audit: 2026-12-09
Repo: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`
Branch: `main`
Commit: `f6da7ba409a12137c332d552b7c38229f265ae76` (`20261207`)
Remote: `origin` = `ahmadgalihsaputro/welding-production-control` (local = `origin/main` saat audit)
Database: `postgresql://postgres:***@localhost:5432/wpc?schema=public`
Sifat audit: read-only. Tidak ada perubahan source, schema, migration, atau data. Tidak ada commit/push.

---

## A. Ringkasan Eksekutif

Sistem berjalan dan lolos typecheck/build. Alur inti (scan collect, shift, antrean, stok atomik, spooler) sudah punya fondasi yang benar: stok memakai conditional update atomik, shift memakai jam server Asia/Jakarta, print memakai idempotency key, dan Store In hanya terjadi setelah job diterima spooler.

Namun ada dua masalah integritas yang harus ditutup sebelum produksi penuh dipakai:

1. Antrean yang sudah dibatalkan (archived) masih dapat dicetak dan memicu Store In karena endpoint spool hanya memeriksa `status !== 'complete'`, bukan `archived`.
2. Hard-delete transaksi ledger membalik stok dan menghapus baris ledger, tetapi tidak membalik state antrean/print. Ini bisa membuat stok naik dua kali atau antrean tidak bisa dicetak ulang.

Selain itu: hasil cetak berstatus `unknown` tidak punya jalur pemulihan, tiga halaman laporan menampilkan data mock, operator bisa membaca antrean semua line lewat API, nomor antrean rawan duplikat saat scan bersamaan, jam shift yang diedit di Master Data tidak dipakai oleh logika scan, dan backup otomatis tidak pernah berjalan karena tidak ada scheduler.

Jumlah temuan: **2 Critical, 6 High, 12 Medium, 5 Low**.

Bukti runtime terbatas: database `public` hanya berisi master data (31 part, 26 kanban config, 5 routing, 5 material request, 5 schedule item) dan nol transaksi produksi/ledger. Uji printer, scanner fisik, dan browser tidak dijalankan. Semua klaim yang butuh perangkat ditandai **Belum Diuji** atau **Potential Risk — Belum Terverifikasi**.

---

## B. Lingkup, Metode, dan Batasan

Lingkup:
- Backend Express + Prisma: auth, scan, routing supplier, collect plan, antrean, stok, ledger, printing/spooler, report, settings, master data, user/device.
- Frontend React: routing, navigasi, role guard, halaman antrean, stock, laporan, cetak, preferensi shift.
- Database schema dan integritas relasi.
- Test suite, build, typecheck, dan validasi Prisma.

Metode:
- Baca source langsung (source of truth), cocokkan dengan `origin/main`.
- Jalankan perintah non-mutasi: `prisma validate`, typecheck backend/frontend, build frontend, `git diff --check`, test subset non-DB.
- Query baca-saja ke schema `public` memakai skrip repo `backend/audit-db.ts`.
- Tidak menjalankan test yang membuat/menghapus fixture database.

Batasan:
- Printer fisik, scanner HID, kamera, dan alur browser end-to-end tidak diuji.
- Tidak ada akses ke GitHub UI; perbandingan memakai ref `origin/main` lokal.
- `TODO_FIXES.md` yang disebut brief tidak ada di repo.
- Skema `wpc_audit`, port 4100/5273, dan worktree trial tidak dipakai sesuai aturan single-source.

---

## C. Baseline Teknis

| Item | Hasil |
|---|---|
| `npx prisma validate` (backend) | Valid, exit 0 |
| `npm run typecheck` (backend) | Exit 0 |
| `npm run typecheck` (frontend) | Exit 0 |
| `npm run build` (frontend) | Exit 0; JS 679.33 kB (gzip 191.40 kB), CSS 98.24 kB (gzip 17.65 kB), single chunk |
| `git diff --check` | Bersih |
| Backend test non-DB | 208 lulus, 0 gagal |
| Frontend test | 186 test, 182 lulus, **4 gagal** |
| DB operational rows | QueueItem 0, LedgerEntry 0, CompletedBox 0, ShiftRecord 0, IO 0 |
| Working tree | Hanya `D "~$KOMPOSISI RB.G.xlsx"` (file lock Excel, sudah ada sebelum audit) |

Catatan test:
- Backend `npm test` menjalankan `tests/*.test.ts`, termasuk 9 file yang menulis fixture ke database live (`collectPlanRoute`, `collectStoreOut`, `kanbanQtySync`, `qrPartNumberScan`, `queueLabelPrint`, `scanCollect`, `scanPartNumberQueue`, `scanProcess`, `stock`). Karena audit read-only, hanya 208 test non-DB yang dijalankan.
- Frontend tidak punya script `npm test`; test dijalankan lewat `backend/node_modules/.bin/tsx --test tests/*.test.ts`.

---

## D. Arsitektur dan Alur Utama

1. Scanner mengirim `POST /api/scan` dengan pairing code atau sesi user.
2. `scanProcess` menentukan tipe part dari payload QR atau part number polos.
3. Part Assy/Sub Assy/Part masuk ke antrean produksi (`QueueItem`) dan melakukan **Store Out** satu paket Kanban.
4. Part Child/Nut/Press Part/Bolt masuk ke alur supplier (`MaterialRequest`), bukan antrean produksi.
5. Target shift dihitung dari jam server Asia/Jakarta dan ProductionCalendar.
6. Cetak label memakai `POST /api/printing/spool`: klaim `printStatus: pending → printing`, kirim ke Windows spooler, lalu finalisasi `Store In` + `printedQty`.
7. Monitoring memakai REST `/api/production/queue` dan SSE `/api/scan/events`.

Fondasi yang sudah benar:
- `applyStockMovement` memakai `updateMany` dengan syarat stok cukup (atomik).
- Shift memakai `Asia/Jakarta`; 00:00–07:29 masuk Shift 2 hari sebelumnya.
- `finalizeQueuePrint` memakai conditional update agar replay tidak menambah stok dua kali.
- Idempotency key unik di `KanbanScanEvent` dan `QueuePrintJob`.

---

## E. Matriks Peran dan Hak Akses (kondisi kode saat ini)

| Kapabilitas | Admin | Leader | Operator | Management |
|---|---|---|---|---|
| Lihat semua area | Ya | Ya | Tidak (UI), **Ya (API)** | Ya |
| Cetak lintas area | Ya | Ya (area bypass) | Tidak | Tidak |
| Cetak lintas shift | Ya | Tidak | Tidak | Tidak |
| Batalkan antrean | Ya | Ya (API), UI admin-only | Tidak | Tidak |
| Ubah stok | Ya | **Ya** | Tidak | Tidak |
| Tambah/arsip/hapus item stok | Tidak ada endpoint | Tidak | Tidak | Tidak |
| Hapus transaksi ledger | Ya | Tidak | Tidak | Tidak |
| Unduh backup database | Ya | **Ya** | Tidak | Tidak |
| Hasil produksi / NG | Ya | Ya | Ya (tanpa cek area) | Tidak |
| Laporan | Ya | Ya | **Bisa via API** | Ya |

Temuan peran:
- Role `Supplier` tidak ada di enum `Role` (`backend/prisma/schema.prisma:10-17`). Alur supplier berjalan lewat device/scanner dan `MaterialRequest`, bukan akun supplier. Bila organisasi mengharapkan login supplier, fitur ini belum ada. **Potential Risk — Belum Terverifikasi** terhadap kebutuhan bisnis.
- Operator tidak melihat menu Inventory/Reports, tetapi endpoint baca tetap terbuka untuk semua user login (M-03).

---

## F. Temuan Critical

### C-01 — Antrean yang dibatalkan masih bisa dicetak dan memicu Store In

- Prioritas: **Critical**
- Modul: Production Queue / Printing
- Lokasi: `backend/src/routes/printing.ts:88-91`, `:126-134`; `backend/src/routes/production.ts:325-353`; `frontend/src/pages/production/ProductionQueuePage.tsx:514-540`
- Kondisi pemicu: Admin membatalkan antrean (`archived=true`), lalu halaman operator yang masih terbuka (stale state) atau pemanggilan API langsung mencetak item tersebut.
- Dampak operasional: Label untuk order yang sudah dibatalkan tetap tercetak. `finalizeQueuePrint` menjalankan Store In, `printedQty` bertambah, dan antrean archived tetap punya riwayat cetak. Kontrol pembatalan admin dapat dilewati.
- Reproduksi (konseptual, belum dijalankan karena read-only):
  1. Scan collect sampai terbentuk `QueueItem` dengan `printStatus=pending`.
  2. `PATCH /api/production/queue/:id/cancel` sebagai admin.
  3. Dari tab yang belum refresh, `POST /api/printing/spool` dengan `queueItemId` yang sama.
  4. Spooler menerima job → `finalizeQueuePrint` → Store In + `printedQty`.
- Bukti:
  - `printing.ts:89` hanya menolak `queueItem.status === 'complete'`.
  - Tidak ada pemeriksaan `queueItem.archived`.
  - `production.ts:341-348` hanya set `archived`, tidak mengubah `printStatus` dan tidak membalik stok.
  - `finalizeQueuePrint` (`backend/src/lib/queuePrint.ts:43-63`) tidak memeriksa `archived`.
- Rekomendasi: Tolak cetak bila `archived=true`. Saat cancel, tetapkan `printStatus='cancelled'` (butuh nilai enum baru) atau blokir di query klaim. Pertimbangkan reversal stok eksplisit dengan ledger `Cancel Return` dan audit.
- Risiko bila tidak diperbaiki: Order batal tetap menghasilkan label dan pergerakan stok; kontrol produksi dan audit tidak dapat dipercaya.

### C-02 — Hard-delete ledger tidak membalik state antrean/print, memungkinkan stok naik dua kali

- Prioritas: **Critical**
- Modul: Inventory / Ledger / Printing
- Lokasi: `backend/src/lib/ledgerDeletion.ts:44-57`, `:81-121`; `backend/src/routes/report.ts:177-190`
- Kondisi pemicu: Admin menghapus transaksi `Collect Pickup` atau `Store In` dari halaman Transaction Report.
- Dampak operasional:
  - Hapus `Collect Pickup`: stok Store kembali, tetapi `QueueItem` tetap aktif dan `printStatus` tetap `pending`. Cetak ulang menambah Store In lagi → stok naik melebihi fisik.
  - Hapus `Store In`: stok turun, tetapi `QueueItem.printedQty` dan `printStatus` tidak berubah; label yang sudah tercetak tidak bisa dicetak ulang dan stok tidak cocok dengan riwayat.
  - Balance ledger setelahnya di-rewrite, tetapi tidak ada relasi ke `QueueItem`, `QueuePrintJob`, atau `MaterialRequest`.
- Reproduksi (konseptual):
  1. Scan collect (ledger `Collect Pickup -qty`).
  2. Hapus transaksi tersebut di `/reports/transactions`.
  3. Cetak label antrean yang sama.
  4. Store In `+qty` terjadi di atas stok yang sudah dikembalikan.
- Bukti:
  - `ledgerDeletion.ts:81-93` hanya membalik `StockItem.store`.
  - `ledgerDeletion.ts:102` hard-delete baris ledger.
  - `ledgerDeletion.ts:113-119` hanya menulis audit log penghapusan.
  - Tidak ada update ke `QueueItem`/`QueuePrintJob`/`MaterialRequest`.
- Rekomendasi: Ganti hard-delete dengan reversal transaction (`type='Reversal'`, `qty=-entry.qty`) yang juga membalik state bisnis terkait, atau larang hapus untuk tipe `Collect Pickup`/`Store In` yang sudah terhubung ke antrean/print. Minimal: tolak hapus bila `reference` dipakai `QueuePrintJob`/`KanbanScanEvent`.
- Risiko bila tidak diperbaiki: Stok fisik dan sistem berbeda tanpa jejak yang bisa direkonsiliasi.

---

## G. Temuan High

### H-01 — Status cetak `unknown`/`printing` tidak punya jalur pemulihan

- Prioritas: **High**
- Modul: Printing
- Lokasi: `backend/src/routes/printing.ts:162-250`; `backend/src/lib/queuePrint.ts:35-39`; `backend/src/routes/production.ts:164-167`
- Kondisi pemicu: Spooler timeout, PowerShell gagal setelah job mungkin diterima, atau finalisasi gagal.
- Dampak: `QueueItem.printStatus` menjadi `printing` atau `unknown`. Endpoint spool menolak semua percobaan berikutnya (`printStatus !== 'pending'`), dan tidak ada endpoint admin untuk reset ke `pending`, menandai gagal, atau menutup job. Satu item bisa tertahan permanen.
- Bukti:
  - `printing.ts:200-206` dan `:232-234` menulis `unknown`.
  - `printing.ts:101-102` menolak `printStatus !== 'pending'`.
  - Pencarian `printStatus: 'pending'` hanya menemukan klaim awal; tidak ada route recover/reset.
- Rekomendasi: Tambah route admin `POST /api/production/queue/:id/print/recover` dengan aksi eksplisit: `mark-failed` (tidak Store In, izinkan ulang) atau `confirm-printed` (Store In manual dengan audit). Wajib audit dan alasan.
- Risiko: Label tidak bisa dicetak saat shift berjalan; operator menunggu atau memakai jalan pintas di luar sistem.

### H-02 — Tiga halaman laporan dan matriks permission memakai data mock

- Prioritas: **High**
- Modul: Reports / User Management
- Lokasi: `frontend/src/pages/reports/ProductionReportPage.tsx:15,74,150`; `frontend/src/pages/reports/NgReportPage.tsx:15`; `frontend/src/pages/reports/MaterialUsagePage.tsx:13`; `frontend/src/pages/users/RolesPermissionsPage.tsx:9,181`
- Kondisi pemicu: Buka menu Production Report, NG Report, Material Usage, atau Roles & Permissions.
- Dampak: Angka produksi, NG, material usage, dan matriks hak akses adalah data statis dari `src/data/mock.ts`. Pengguna dapat mengambil keputusan operasional dari data palsu.
- Bukti: import langsung `dailyProductionTrend`, `productionReportRows`, `ngReasonRows`, `materialUsageRows`, `permissionMatrix`; tidak ada fetch API di halaman-halaman tersebut. Backend sudah menyediakan `/api/report/production`, `/api/report/ng`, `/api/report/material-usage`.
- Rekomendasi: Sambungkan ke endpoint nyata atau beri label jelas "Data contoh" dan nonaktifkan dari navigasi. Untuk Roles & Permissions, ganti dengan konfigurasi role nyata atau hapus menu.
- Risiko: Laporan manajemen salah; audit menemukan angka yang tidak pernah ada di database.

### H-03 — Operator dapat membaca antrean semua line lewat API

- Prioritas: **High**
- Modul: Authorization / Production Queue
- Lokasi: `backend/src/lib/queueAccess.ts:29-39`; `backend/src/routes/production.ts:130-147`
- Kondisi pemicu: `GET /api/production/queue` dengan akun operator.
- Dampak: `visibleQueueItems` untuk operator hanya memfilter `type` (Assy/Sub Assy), tidak memfilter `line` atau `partNumbers`. Operator dapat melihat seluruh antrean line lain, termasuk part number dan target shift. UI menyaring di client, tetapi API tetap membocorkan data dan bisa dipakai untuk scripting.
- Bukti: baris 35-37 hanya filter tipe; parameter `areas` tidak dipakai. Bandingkan dengan `canReceiveQueueEvent` yang sudah memfilter area.
- Rekomendasi: Gunakan `matchesOperatorArea` di `visibleQueueItems` (sama seperti cetak), dan kembalikan 403/daftar kosong untuk role tak dikenal.
- Risiko: Kebocoran data produksi antarline dan potensi operator mencetak berdasarkan data line lain (meski cetak masih diblokir area).

### H-04 — Nomor antrean rawan duplikat saat scan bersamaan

- Prioritas: **High**
- Modul: Queue numbering / DB integrity
- Lokasi: `backend/src/lib/queue.ts:79-82`; `backend/prisma/schema.prisma:274-309`
- Kondisi pemicu: Dua scan collect masuk bersamaan.
- Dampak: Keduanya membaca `_max(no)` yang sama lalu menulis `no` yang sama. Tidak ada unique constraint maupun advisory lock pada penomoran. Urutan antrean dan tampilan menjadi ambigu.
- Bukti: `aggregate({_max:{no:true}})` lalu `create`; `QueueItem.no` bukan `@unique`; tidak ada index/constraint penomoran.
- Rekomendasi: Tambah `@@unique` per scope (misalnya `[collectDate, targetShift, no]` setelah aturan bisnis disepakati) atau gunakan sequence per hari/shift di dalam transaksi dengan advisory lock. Minimal, serialisasi pembuatan nomor.
- Risiko: Duplikasi nomor permanen; reorder (`PUT /queue/order`) juga menulis ulang `no` tanpa constraint sehingga bisa bertabrakan.

### H-05 — Jam shift dapat diedit di Master Data tetapi diabaikan oleh logika scan

- Prioritas: **High**
- Modul: Shift Configuration
- Lokasi: `backend/src/lib/collectShift.ts:30-54,78-95`; `backend/src/routes/master.ts:1252-1293`; `frontend/src/pages/master/ShiftsPage.tsx:180-192`
- Kondisi pemicu: Admin mengubah `start`/`end` shift di halaman Shift & Working Hours.
- Dampak: Nilai tersimpan dan tampil, tetapi scan tetap memakai 07:30 dan 20:30 hardcoded. Admin dapat mengira window shift sudah berubah, padahal tidak. Test justru menegaskan batas tidak bisa dipindahkan.
- Bukti: komentar `collectShift.ts:30` menyatakan config hanya mengaktifkan/menonaktifkan shift; `SHIFT_1_START_SECONDS` dan `SHIFT_2_START_SECONDS` konstan.
- Rekomendasi: Nonaktifkan input jam di UI dan tampilkan sebagai read-only, atau hormati config dengan validasi ketat. Beri peringatan eksplisit bila jam tidak dipakai.
- Risiko: Kesalahan operasional saat pergantian shift; scan masuk ke shift yang salah menurut ekspektasi admin.

### H-06 — Backup otomatis tidak pernah berjalan

- Prioritas: **High**
- Modul: Backup & Maintenance
- Lokasi: `backend/src/routes/settings.ts:317-327`, `:53-74`; tidak ada worker/cron
- Kondisi pemicu: Set `automatic=true` dan jadwal backup.
- Dampak: Setting tersimpan, tetapi tidak ada scheduler yang menjalankan `pg_dump`. Backup hanya terjadi saat admin menekan tombol. Organisasi bisa mengira data aman padahal tidak ada backup berkala.
- Bukti: pencarian `automatic|retentionDays|setInterval|cron` hanya menemukan route settings dan interval SSE; tidak ada job backup.
- Rekomendasi: Tambah scheduler (cron/worker) atau hapus opsi otomatis dan tampilkan "manual only". Pastikan retensi berjalan otomatis.
- Risiko: Kehilangan data tanpa backup terbaru.

---

## H. Temuan Medium

### M-01 — Manajemen stok admin terbatas pada koreksi angka

- Prioritas: **Medium**
- Modul: Inventory
- Lokasi: `backend/src/routes/inventory.ts:111-166`; `frontend/src/pages/master/LocationsPage.tsx:143-184,235`
- Kondisi: Admin ingin menambah/mengarsipkan/menghapus item stok atau mengubah metadata.
- Dampak: Hanya ada `POST /inventory/adjustment` (`newStore` atau `qty`). Tidak ada create/archive/delete item stok, tidak ada edit deskripsi/kategori/lokasi dari halaman stok. Penghapusan part lewat Master Part adalah satu-satunya jalur dan berisiko (M-10).
- Bukti: `adjustmentSchema` hanya `newStore|qty|reason|location`; UI hanya dialog "Ubah stok"; `requireRole('admin','leader')`.
- Rekomendasi: Tambah operasi stok eksplisit dengan audit, atau tegaskan bahwa pembuatan item hanya lewat Master Part. Batasi adjustment ke admin bila kebijakan menghendaki.
- Risiko: Admin memakai jalur tidak resmi (edit DB) atau meninggalkan item stok yang tidak bisa diarsipkan.

### M-02 — Role Supplier tidak ada; alur supplier bergantung pada device pairing

- Prioritas: **Medium**
- Modul: Auth / Supplier
- Lokasi: `backend/prisma/schema.prisma:10-17`; `backend/src/lib/scanProcess.ts:156-241`
- Kondisi: Organisasi ingin supplier login dan melihat antreannya sendiri.
- Dampak: Tidak ada akun/role supplier. Semua scan supplier memakai device pairing atau user produksi. Tidak ada isolasi data per supplier.
- Bukti: enum `Role` hanya operator/leader/admin/management; `MaterialRequest.requester` berupa string.
- Rekomendasi: Konfirmasi kebutuhan. Bila supplier tidak perlu login, dokumentasikan. Bila perlu, tambah role dan scope data.
- Risiko: **Potential Risk — Belum Terverifikasi** terhadap kebutuhan bisnis; jangan asumsikan fitur ada.

### M-03 — Endpoint baca inventory/material/report terbuka untuk semua user login

- Prioritas: **Medium**
- Modul: Authorization
- Lokasi: `backend/src/routes/inventory.ts:10`; `backend/src/routes/report.ts:8,29-176`; `backend/src/routes/material.ts:11,24,181-190`; `backend/src/routes/production.ts:402,497,562`
- Kondisi: Operator memanggil endpoint laporan/stok langsung.
- Dampak: Operator dapat membaca seluruh stok, ledger, report produksi, report NG, material request, dan buffer. UI menyembunyikan menu, tetapi API tidak.
- Bukti: hanya `router.use(authenticate)`, tanpa `requireRole` pada GET tersebut. Pengecualian: `/api/report/audit` sudah dibatasi.
- Rekomendasi: Terapkan role matriks yang sama dengan navigasi. Minimal batasi laporan ke leader/admin/management.
- Risiko: Kebocoran data biaya/stok dan data produksi lintas area.

### M-04 — Input hasil produksi/NG tidak memvalidasi area, shift efektif, atau tanggung jawab operator

- Prioritas: **Medium**
- Modul: Production Results / NG
- Lokasi: `backend/src/routes/production.ts:432-494`, `:523-...`
- Kondisi: Operator mengirim `POST /api/production/results` atau `/ng` dengan `line`, `shift`, `date`, `type` bebas.
- Dampak: Operator dapat menulis hasil untuk line/shift/tanggal lain, menimpa data yang sudah ada (upsert), dan tidak ada kaitan dengan work area.
- Bukti: schema hanya memvalidasi tipe dan rentang; tidak ada pencocokan `req.user.areas` atau `effectiveShift`.
- Rekomendasi: Validasi line/type terhadap work area user; validasi shift terhadap shift efektif; batasi tanggal (hari ini/kemarin) atau izinkan koreksi hanya admin dengan audit.
- Risiko: Data produksi tidak akurat dan dapat dimanipulasi.

### M-05 — Query panas tanpa index dan N+1 pada daftar antrean

- Prioritas: **Medium**
- Modul: Performance / DB
- Lokasi: `backend/prisma/schema.prisma:274-309` (QueueItem tanpa `@@index`), `:429-442` (LedgerEntry tanpa index), `backend/src/routes/production.ts:148-154`
- Kondisi: Data antrean/ledger bertambah.
- Dampak: `GET /queue` memindai seluruh QueueItem lalu memanggil `getKanbanQuantity` per item (N+1). Ledger filter per part/tanggal juga full scan. Waktu muat naik seiring data.
- Bukti: hanya `QueueItem.part` FK tanpa index; `LedgerEntry` tanpa index; loop `Promise.all(map(getKanbanQuantity))`.
- Rekomendasi: Tambah index `QueueItem(archived, status, type, line, no)`, `QueueItem(partNumber, collectDate)`, `LedgerEntry(partNumber, time)`; batch lookup kanban quantity.
- Risiko: Dashboard/antrean melambat saat volume produksi nyata.

### M-06 — `/api/scan/pending` tanpa autentikasi

- Prioritas: **Medium**
- Modul: Security
- Lokasi: `backend/src/routes/scan.ts:96-102`
- Kondisi: Siapa pun di LAN memanggil endpoint.
- Dampak: Jumlah scan pending dan part number terbaru dapat dibaca tanpa login.
- Bukti: route tidak memakai `authenticate`; berbeda dengan `/scan/events` dan `/scan/devices`.
- Rekomendasi: Tambah `authenticate` + role yang berhak (admin/leader), atau pastikan data tidak sensitif dan dokumentasikan.
- Risiko: Kebocoran informasi operasional kecil, tetapi bertentangan dengan model akses lain.

### M-07 — Menonaktifkan satu shift memblokir semua scan

- Prioritas: **Medium**
- Modul: Shift
- Lokasi: `backend/src/lib/collectShift.ts:62-95`
- Kondisi: Admin menonaktifkan Shift 1 atau Shift 2 di konfigurasi.
- Dampak: Scan dari shift aktif ditolak karena target shift harus aktif juga. Contoh: hanya Shift 1 aktif → semua scan Shift 2 ditolak, dan Shift 1 ditolak karena target Shift 2 tidak aktif. Praktis semua scan berhenti.
- Bukti: `activeShifts.has(sourceShift)` dan `activeShifts.has(targetShift)` keduanya wajib.
- Rekomendasi: Pisahkan "shift berjalan" dan "shift target"; bila target tidak aktif, tetap izinkan scan dengan peringatan atau fallback ke tanggal produksi berikutnya.
- Risiko: Produksi berhenti karena satu perubahan konfigurasi.

### M-08 — Restore antrean tidak dapat diakses dari UI

- Prioritas: **Medium**
- Modul: Production Queue
- Lokasi: `backend/src/routes/production.ts:356-382`; `backend/src/routes/production.ts:136-146`
- Kondisi: Antrean sudah dibatalkan.
- Dampak: Endpoint restore ada, tetapi `GET /queue` memfilter `archived:false` dan tidak ada halaman daftar arsip. Setelah refresh, item yang dibatalkan hilang dari UI dan tidak bisa dipulihkan tanpa API.
- Bukti: tidak ada parameter `archived` di GET queue; UI tidak punya menu arsip.
- Rekomendasi: Tambah filter arsip dan tombol Pulihkan untuk admin, atau hapus endpoint restore bila tidak dipakai.
- Risiko: Kesalahan cancel tidak bisa diperbaiki operator/admin di lapangan.

### M-09 — Lokasi stok berupa teks bebas, default tidak valid

- Prioritas: **Medium**
- Modul: Inventory / Data integrity
- Lokasi: `backend/prisma/schema.prisma:392-412`; `backend/src/routes/master.ts:123-135`
- Kondisi: Part baru dibuat.
- Dampak: `StockItem.location` default `'Box standard · '` (dengan separator menggantung) dan tidak punya FK ke `InventoryLocation`. Filter lokasi dan laporan bisa tidak cocok dengan master lokasi.
- Bukti: field `String`, tanpa relasi; nilai default literal.
- Rekomendasi: Jadikan `location` FK ke `InventoryLocation.code` atau validasi terhadap master; perbaiki default.
- Risiko: Data lokasi tidak konsisten dan sulit direkonsiliasi.

### M-10 — Hapus part dan hapus collect plan tidak menjaga integritas relasi

- Prioritas: **Medium**
- Modul: Master Data / Collect Plan
- Lokasi: `backend/src/routes/master.ts:273-320`; `backend/src/routes/production.ts:730-742`; `backend/prisma/schema.prisma:274-309`
- Kondisi: Admin menghapus part yang masih punya `LedgerEntry`, `MaterialRequest`, `BufferItem`, atau menghapus collect plan yang sudah punya scan/queue.
- Dampak:
  - Part delete memeriksa jumlah transaksi produksi, BOM, routing, schedule, tetapi tidak memeriksa ledger/material/buffer. FK `Restrict` akan membuat request gagal 500, atau bila tidak ada FK terkait, item stok dan histori bisa hilang.
  - Collect plan delete tidak memeriksa `KanbanScanEvent`/`QueueItem`; `collectPlanId` menjadi referensi dangling karena tidak ada FK.
- Bukti: query pengecekan tidak menyertakan `ledgerEntry`, `materialRequest`, `bufferItem`; `QueueItem.collectPlanId` hanya `String?` tanpa relasi.
- Rekomendasi: Tambah pengecekan lengkap dan pesan 409 yang jelas; tambah FK `onDelete: Restrict`/`SetNull` untuk `collectPlanId`.
- Risiko: Error 500 saat admin menghapus, atau data operasional orphan.

### M-11 — Test frontend merah dan beberapa test menguji fitur yang sudah dihapus

- Prioritas: **Medium**
- Modul: Quality / Test
- Lokasi: `frontend/tests/menuRoles.test.ts:12-16`; `frontend/tests/queueAllocation.test.ts:3`; `frontend/tests/queueLabelPrint.test.ts:19-29,39-45`
- Kondisi: Jalankan seluruh test frontend.
- Dampak: 4 test gagal. `queueAllocation.test.ts` mengimpor `src/lib/queueAllocation` yang tidak ada; `menuRoles` mengharapkan `/production/allocation` yang sudah dihapus; `queueLabelPrint` mengharapkan markup lama (1 Button, disabled tanpa cek shift). Regresi nyata tidak terdeteksi karena suite merah.
- Bukti: hasil run 186 test, 182 pass, 4 fail; file modul hilang; route allocation tidak ada di `App.tsx`/`navigation.ts`.
- Rekomendasi: Hapus/Perbarui test yang menguji fitur dihapus; perbaiki asersi markup; jadikan test frontend bagian dari CI dengan exit code.
- Risiko: Perubahan UI berikutnya tidak terlindungi test.

### M-12 — Endpoint reorder antrean menulis ulang nomor global dan terbuka untuk operator

- Prioritas: **Medium**
- Modul: Queue
- Lokasi: `backend/src/routes/production.ts:294-323`
- Kondisi: `PUT /api/production/queue/order` dipanggil.
- Dampak: Semua `no` diubah menjadi 1..N tanpa unique constraint. Operator memiliki izin memanggil endpoint ini meskipun UI tidak menyediakannya. Dua request bersamaan dapat menghasilkan nomor duplikat.
- Bukti: `operatorRoles` mencakup operator; update `no: index+1` per id.
- Rekomendasi: Batasi ke admin/leader, validasi himpunan id lengkap, dan gunakan transaksi dengan lock/constraint.
- Risiko: Urutan antrean kacau dan nomor duplikat.

---

## I. Temuan Low

### L-01 — Default JWT 15 menit dapat memaksa logout di tengah shift

- Prioritas: **Low**
- Modul: Auth
- Lokasi: `backend/src/config/env.ts:14-15`; `frontend/src/contexts/AuthContext.tsx:235-241`
- Kondisi: `JWT_EXPIRES_IN` tidak diset.
- Dampak: Token 15 menit; refresh `/me` tidak menerbitkan token baru; user logout saat shift berjalan. Saat audit, `.env` menyetel `12h`, jadi risiko hanya bila env hilang/berubah.
- Rekomendasi: Dokumentasikan wajib `JWT_EXPIRES_IN` minimal satu shift, atau tambah refresh token/sliding session.
- Risiko: Operator kehilangan sesi saat produksi.

### L-02 — Upsert hasil produksi menimpa, bukan mengakumulasi

- Prioritas: **Low**
- Modul: Production Results
- Lokasi: `backend/src/routes/production.ts:445-463`
- Kondisi: Dua operator menyimpan hasil untuk kombinasi tanggal/part/shift/line/process yang sama.
- Dampak: Nilai terakhir menimpa nilai sebelumnya; tidak ada increment atau validasi konflik.
- Rekomendasi: Tegaskan semantik (absolut vs increment) dan audit nilai lama/baru.
- Risiko: Kehilangan angka produksi bila input ganda.

### L-03 — RoleGuard memberi fallback ALL_ROLES untuk path yang tidak dikenal

- Prioritas: **Low**
- Modul: Frontend routing
- Lokasi: `frontend/src/config/access.ts:6-12`
- Kondisi: Path tidak ada di navigasi.
- Dampak: Guard mengizinkan semua role; halaman yang lupa didaftarkan bisa diakses semua role. Saat ini dampaknya kecil karena route yang ada sudah terdaftar (kecuali simulator).
- Rekomendasi: Default deny (`rolesForPath` mengembalikan `[]`) dan daftarkan path publik secara eksplisit.
- Risiko: Kesalahan konfigurasi ke depan menjadi kebocoran akses.

### L-04 — Halaman simulator scanner berada di route publik

- Prioritas: **Low**
- Modul: Security / Tools
- Lokasi: `frontend/src/App.tsx:63`; `frontend/src/pages/tools/ScannerSimulatorPage.tsx:12`
- Kondisi: Siapa pun membuka `/tools/scanner-simulator`.
- Dampak: Halaman tidak butuh login. Penggunaan tetap memerlukan pairing code untuk scan, tetapi halaman pengujian terekspos di produksi.
- Rekomendasi: Lindungi dengan auth admin/leader atau hapus dari build produksi.
- Risiko: Permukaan serangan tambahan dan kebingungan pengguna.

### L-05 — Tombol Cetak/Batalkan berpotensi overflow pada lebar kartu tertentu

- Prioritas: **Low**
- Modul: UI / Queue Card
- Lokasi: `frontend/src/pages/production/ProductionQueuePage.tsx:471-544`; `frontend/src/styles/pages.css:1323-1426`
- Kondisi: Admin membuka kartu dengan `availableKanbans > 1`; lebar container 360–380 px.
- Dampak: Quantity (140 px) + Cetak (min 100 px) + Batalkan (min 100 px) + gap (16 px) ≈ 356 px. Container query baru aktif pada `max-width: 360px`, jadi di atas 360 px tombol bisa meluber atau terpotong. Di bawah 360 px sudah wrap.
- Bukti: CSS `flex-wrap` hanya di dalam `@container (max-width: 360px)`; `.production-queue-card__actions` default tanpa wrap; `.queue-card .btn { width:100% }` masih berlaku.
- Rekomendasi: Aktifkan `flex-wrap: wrap` pada aturan dasar actions, atau naikkan breakpoint container.
- Risiko: **Potential Risk — Belum Terverifikasi** secara visual di browser; verifikasi dengan viewport 361–380 px.

Catatan jawaban atas dua pemeriksaan khusus:
- **Admin stock editing**: ada, tetapi hanya "Ubah stok" di halaman Inventory Location untuk admin dan leader. Tidak ada tambah/arsip/hapus item stok. Adjustment memakai row lock dan menulis ledger + audit; nilai negatif ditolak.
- **Tombol Batalkan/Cetak pada kartu Assy**: label dan handler benar; masalah hanya potensi overflow CSS di atas. Bukan bug fungsional yang terverifikasi.

---

## J. Analisis Shift dan Tanggal Produksi

Kondisi kode sesuai aturan brief:
- Shift 1: 07:30:00–20:29:59; Shift 2: 20:30:00–07:29:59 (`collectShift.ts:30-54`).
- Shift 1 target Shift 2 tanggal yang sama.
- Shift 2 target Shift 1 tanggal produksi berikutnya; setelah tengah malam tetap memakai tanggal sesi sebelumnya (`collectShift.ts:97-105`).
- 00:00–07:29 masuk Shift 2 hari sebelumnya.
- Server memakai `Asia/Jakarta` (`userShift.ts`).
- ProductionCalendar default Senin–Sabtu, holidays dari `AppSetting` (`productionCalendar.ts:10-44`).

Masalah:
- Jam shift di UI tidak memengaruhi logika (H-05).
- Menonaktifkan satu shift memblokir semua scan (M-07).
- `currentUserShift` untuk user rotating berbeda dari `shiftForJakartaClock`; cetak memakai `effectiveShift` user, sedangkan scan memakai jam server. Bila konfigurasi shift user salah, operator bisa melihat antrean tetapi tidak bisa mencetak (pesan "Shift akun belum dapat ditentukan"). Ini by design, tetapi perlu pelatihan admin.

---

## K. Analisis Stok dan Duplikasi Transaksi

Yang sudah benar:
- Store Out collect memakai `applyStockMovement` atomik; stok tidak bisa negatif (`stock.ts:19-41`).
- Print finalization memakai conditional `updateMany` pada `QueuePrintJob` dan `QueueItem`, sehingga replay tidak menambah stok dua kali (`queuePrint.ts:31-63`).
- Duplicate kanban collect dicek lewat `kanbanId`, payload, request pending, event, dan completed box (`scan.ts:287-324`).
- `KanbanScanEvent.idempotencyKey` dan `QueuePrintJob.idempotencyKey` unik di DB.
- Insufficient stock menolak transaksi dan tidak membuat antrean.

Risiko:
- Plain part-number scan hanya memakai idempotency key dari client; tanpa key tidak ada dedupe server (`scan.ts:161`, `:623-629`). Frontend mengirim key, tetapi integrasi scanner/API lain bisa lupa.
- Cancel tidak membalik Store Out (C-01).
- Hard-delete ledger tidak membalik state (C-02).
- Part delete dapat menghapus stok tanpa perlindungan ledger lengkap (M-10).
- Reorder antrean tidak unik (M-12).

---

## L. Analisis Cetak Kanban

Alur saat ini:
1. Klien mengirim `queueItemId`, `requestId`, `queueItemQuantity`, `printerId`, `pngBase64`.
2. Server validasi device printer, setting cetak, area/shift, `targetShift`, jumlah kanban, store location aktif.
3. `printStatus: pending → printing` secara kondisional.
4. Job `spoolStatus: sending` dibuat.
5. PowerShell mengirim PNG ke printer.
6. `finalizeQueuePrint`: `spoolStatus: sending → spooled`, `printedQty += labelQuantity`, Store In, audit.

Kekuatan:
- Idempotency key dan conditional claim mencegah dua job untuk item yang sama.
- Store In hanya di finalize, bukan saat gagal.
- Hasil tidak pasti ditahan (`unknown`) dan tidak di-retry buta.

Kelemahan:
- `archived` tidak dicek (C-01).
- `unknown` tidak punya recovery (H-01).
- `QueuePrintJob.spoolStatus` default `"spooled"` di schema (`schema.prisma:569`). Semua pembuatan saat ini eksplisit `"sending"`, tetapi default berbahaya untuk kode masa depan; seharusnya `"sending"` atau tanpa default.
- Sukses spooler bukan konfirmasi kertas keluar; ini keterbatasan teknis yang perlu komunikasi ke operator.
- Test frontend untuk perilaku cetak sudah tidak cocok dengan implementasi (M-11).

---

## M. Kualitas Kode, Keamanan, Integritas DB, dan Cakupan Test

Keamanan:
- `helmet`, CORS terbatas, rate limit login/scan/print, JWT wajib via env, password bcrypt. Baik.
- `/api/scan/pending` publik (M-06).
- Endpoint baca terlalu terbuka (M-03).
- Backup DB dapat diunduh leader (`settings.ts:370`), bukan hanya admin. Pertimbangkan membatasi ke admin karena berisi seluruh data.
- Simulator publik (L-04).
- `pg_dump` menerima `DATABASE_URL` sebagai argumen proses; password dapat terlihat di daftar proses. Risiko rendah di server tunggal, tetapi bisa dipindah ke env `PGPASSWORD`.

Integritas DB:
- `QueueItem.no` tanpa unique.
- `QueueItem.collectPlanId`, `KanbanScanEvent.queueItemId`, `QueuePrintJob.queueItemId` tanpa FK.
- `StockItem.location` tanpa FK.
- `QueuePrintJob.spoolStatus` default salah.
- Index kurang pada `QueueItem` dan `LedgerEntry`.
- `CompletedBox`, `ProductionShiftRecord`, `MaterialRequest`, `KanbanScanEvent` sudah punya unique yang relevan.

Performa:
- Bundle frontend satu chunk 679 kB (191 kB gzip); muat awal di tablet LAN bisa lambat.
- N+1 kanban quantity pada GET queue.
- Belum ada pagination pada beberapa GET report/queue.
- SSE sudah dipakai untuk update; polling 30–60 detik masih ada untuk queue/alerts/profile.

Cakupan test:
- Backend: 208 test non-DB lulus. 9 file test DB tidak dijalankan karena menulis fixture (bukan karena gagal).
- Frontend: 186 test, 4 gagal; tidak ada script test resmi.
- Tidak ada test E2E browser/printer/scanner.
- Tidak ada test untuk cancel+print, recovery unknown, role scope operator, atau backup scheduler.

---

## N. Rekomendasi Prioritas dan Rencana Perbaikan

Urutan perbaikan yang disarankan:

1. **C-01**: Blokir cetak untuk `archived`; tambah status cetak `cancelled`. Uji stale-tab print.
2. **C-02**: Ganti hard-delete ledger dengan reversal yang membalik state antrean/print, atau larang hapus transaksi yang terhubung.
3. **H-01**: Endpoint admin recover `unknown`/`printing` dengan dua aksi eksplisit dan audit.
4. **H-02**: Sambungkan laporan ke API nyata atau tandai demo dan sembunyikan dari navigasi.
5. **H-03**: Terapkan filter area pada `visibleQueueItems`.
6. **H-04**: Unique constraint/sequence nomor antrean.
7. **H-05**: Read-only atau hormati jam shift di UI.
8. **H-06**: Scheduler backup atau hapus klaim otomatis.
9. **M-01 s.d. M-12**: stock CRUD/role, supplier decision, role baca, validasi hasil produksi, index, auth pending, shift inactive, restore UI, lokasi FK, delete guard, test frontend, reorder.
10. **L-01 s.d. L-05**: hardening dan verifikasi visual.

Perbaikan cepat (≤1 hari):
- C-01 (cek `archived` di printing).
- H-03 (pakai `matchesOperatorArea`).
- M-06 (auth pending).
- M-11 (hapus/perbaiki test usang).
- H-02 (label "data contoh" bila integrasi belum siap).

Perbaikan yang butuh desain:
- C-02 (model reversal transaksi).
- H-01 (state machine cetak).
- H-04 (penomoran antrean).
- M-02 (role supplier).

---

## Lampiran A — Perintah Verifikasi dan Hasil

```
npx prisma validate
# The schema at prisma\schema.prisma is valid, exit 0

npm run typecheck   # backend, exit 0
npm run typecheck   # frontend, exit 0
npm run build       # frontend, exit 0
git diff --check    # exit 0
```

Test:
- Backend non-DB: `tests 208, pass 208, fail 0, skipped 0`.
- Frontend: `tests 186, pass 182, fail 4`.
- File gagal: `menuRoles.test.ts`, `queueAllocation.test.ts`, `queueLabelPrint.test.ts` (2 asersi).

DB read-only (`backend/audit-db.ts`):
```
ProductionPart 31, StockItem 31, KanbanPartConfig 26, BOM 55, Routing 5,
QueueItem 0, CompletedBox 0, ShiftRecord 0, NGRecord 0, LedgerEntry 0,
BufferItem 0, PendingProdRequest 0, ScheduleItem 5, MaterialRequest 5,
OrphanStockItem_NoProdPart 0
```

## Lampiran B — Bukti file utama

- `backend/src/routes/printing.ts:55-250`
- `backend/src/lib/queuePrint.ts:1-76`
- `backend/src/routes/production.ts:90-167,294-382,432-494`
- `backend/src/lib/queue.ts:74-105`
- `backend/src/lib/queueAccess.ts:18-87`
- `backend/src/lib/ledgerDeletion.ts:44-130`
- `backend/src/lib/collectShift.ts:30-108`
- `backend/src/lib/scan.ts:91-104,240-469,557-629`
- `backend/src/lib/scanProcess.ts:140-241`
- `backend/src/lib/stock.ts:19-56`
- `backend/prisma/schema.prisma:10-17,274-309,392-412,554-575`
- `frontend/src/pages/production/ProductionQueuePage.tsx:400-545`
- `frontend/src/styles/pages.css:1262-1426`
- `frontend/src/pages/master/LocationsPage.tsx:143-184,235`
- `frontend/src/pages/reports/*.tsx` (mock imports)
- `frontend/src/data/navigation.ts`, `frontend/src/config/access.ts`, `frontend/src/App.tsx`

---

## Penutup

Audit selesai. Tidak ada perubahan source, konfigurasi, schema, migration, atau data. Tidak ada commit dan tidak ada push. Langkah berikutnya menunggu keputusan pengguna mengenai prioritas perbaikan.
