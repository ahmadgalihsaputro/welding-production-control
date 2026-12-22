# Rencana Perbaikan Audit Weekly Plan dan Antrean Operator

> **Untuk pelaksana:** Gunakan `executing-plans` dan `test-driven-development`. Kerjakan urut, buktikan tes regresi gagal sebelum perbaikan dan lulus setelahnya. Centang langkah hanya setelah hasilnya tercatat.

**Tujuan:** Tutup temuan audit Task 1–4 sebelum aktivasi pilot Assy Robot G.

**Pendekatan:** Perbaiki alur satu klik dan edit yang sudah ada. Pertahankan transaksi, snapshot alokasi, dan History. Tambahkan regresi yang menjalankan logika produksi dengan batas dependensi di-mock.

**Teknologi:** TypeScript, Express, Prisma/PostgreSQL, React, `node:test`.

**Spesifikasi:** [Alur Task 1–4](2026-12-21-weekly-plan-siap-dan-antrean-operator.md) dan [desain pilot Robot G](../spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md).

## Keputusan desain untuk ditinjau

- Gunakan perbaikan bertahap pada alur yang ada. Mengganti alur publikasi memperbesar cakupan dan risiko terhadap cetak, stok, dan draft lama.
- Tolak edit jadwal lama yang kepemilikan antreannya tidak bisa dibuktikan. Pencocokan otomatis berdasarkan PN, tanggal, dan shift saja dapat mengaitkan pekerjaan milik rencana lain.
- Nomor Rencana hanya bisa diisi saat Buat. Tampilkan nomor tersimpan sebagai hanya-baca saat Edit. Tolak permintaan edit terjadwal yang mencoba mengganti nomor secara eksplisit.
- Pekerjaan pilot yang terkait slot dikelola melalui Weekly Plan. Pembatalan dan pemulihan antrean umum tidak mengubah unit yang dikelola oleh rencana.

## Batas pelaksanaan

- Kerjakan di workspace utama `welding-production-control`. Gunakan mock dan skrip repo yang sudah ada. Pemeriksaan `wpc/public` hanya-baca.
- Penerapan migrasi, restart layanan aktif, dan aktivasi Stage 4 di luar eksekusi perbaikan. Tidak ada push atau upload ke GitHub.
- Pertahankan Qty Collect per tanggal, pembulatan box, distribusi shift, dan backlog pada tanggal asal.
- Pertahankan pekerjaan lewat, sudah dimulai, sedang diproses cetak, hasil cetak belum pasti, dan hasil cetak tercatat. Jangan mengubah stok atau Ledger.
- Pertahankan alur draft untuk rencana nonpilot dan campuran. Jangan menerbitkan draft lama secara massal.

## Estimasi dan instruksi waktu

| Urutan | Pekerjaan | Menit |
| --- | --- | ---: |
| 1 | Baseline dan prasyarat migrasi | 10 |
| 2 | Buat satu klik, transaksi, dan konflik API | 35 |
| 3 | Preview dan rekonsiliasi edit aman | 35 |
| 4 | Form, daftar, dan detail Weekly Plan | 25 |
| 5 | Refresh antrean pada batas shift Jakarta | 20 |
| 6 | Verifikasi menyeluruh dan review akhir | 25 |
| | **Target kerja** | **150** |
| | Cadangan diagnosis dan uji ulang | 15 |
| | **Batas waktu kerja** | **165** |

Batas penyerahan: **16.00 WIB**. Anggaran ini target, bukan jaminan. Pakai fixture dan runner yang ada. Jalankan cek backend dan frontend secara paralel jika tidak berbagi output. Tempatkan verifikasi akhir paling lambat pukul **15.35 WIB**; jika terlambat, verifikasi perubahan yang sudah ada dan laporkan sisanya. Prioritaskan pencegahan Kanban ganda, perlindungan pekerjaan yang terkunci, dan pencegahan data nonaktif masuk kembali. Jangan melewati kriteria lulus untuk mengejar waktu. Migrasi, UAT operasional, dan aktivasi tetap di luar batas kerja ini.

## Fokus review akhir

- Respons Buat hilang setelah commit; dua request identik bersamaan; ID sama dengan payload berbeda.
- Kanban sudah tercetak bernomor lebih baru daripada Kanban menunggu; klaim cetak terjadi saat Admin menyimpan.
- Jadwal lama tanpa tautan slot; PN atau tanggal nonaktif muncul lagi ketika form dimuat ulang.
- Pengaturan WorkArea berubah setelah preview, sementara alokasi yang dihitung tetap sama.
- Respons antrean dari shift lama datang terakhir; operator kembali ke tab setelah pergantian shift atau lewat tengah malam.

### Task 1: Ambil baseline dan kunci urutan migrasi — 10 menit

**File:** `backend/prisma/schema.prisma`, `backend/prisma/migrations/20261221100000_weekly_plan_create_idempotency/migration.sql`, `backend/tests/unit/stage4HardGate.test.ts`.

- [x] Jalankan `npm test` dari `backend` dan `frontend`. Catat hitungan baseline; audit terakhir: backend 404/404, frontend 378/378.
- [x] Periksa katalog `wpc/public` dalam transaksi `READ ONLY`. Catat status migrasi, indeks unik `createRequestId`, dan keberadaan `active` pada baris PN serta hari. Gunakan hasil ini untuk menentukan kesiapan deployment.
- [x] Verifikasi test gate: Buat dan Simpan Jadwal terblokir saat Stage 4 mati. Catat urutan deployment terpisah: verifikasi migrasi, jalankan backend baru dengan gate tetap mati, cek daftar/detail/draft dengan aman, baru ajukan persetujuan aktivasi. Jika migrasi belum terpasang, jangan jalankan backend baru pada layanan aktif.

### Task 2: Buat satu klik, transaksi, dan konflik API — 35 menit

**File:** `backend/src/routes/weeklyPlan.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/weeklyPlanCreateIdempotency.ts`, `backend/tests/unit/weeklyPlanScheduledCreate.test.ts`.

**Kontrak:** `POST /api/weekly-plan/scheduled` tetap menerima `WeeklyPlanCreateInput & { requestId: string }`. Publikasi baru mengembalikan `201`, replay identik `200`, bentrok bisnis `409`, dan lingkup nonpilot `400`. `POST /api/weekly-plan` tetap menerima draft.

- [ ] Tambahkan tes HTTP yang memakai service kalkulasi/jadwal asli dengan Prisma mock. Asersi: 4 hari, tepat satu `QueueItem` per unit alokasi, PN/tanggal/shift/PCS sesuai snapshot. Gagalkan penulisan antrean pada hari kedua setelah hari pertama berhasil di fixture; pastikan rencana, History, slot, dan antrean tidak tersimpan sebagian. Pastikan tidak ada tulis stok atau Ledger.
- [ ] Tambahkan kasus request identik bersamaan, retry setelah respons hilang, ID sama dengan payload berubah, bentrok nomor/slot, nonpilot, data wajib belum siap, dan Master Data berubah sebelum transaksi. Tegaskan satu rencana/satu set Kanban untuk retry identik. Uji alokasi 1.250 pcs dan backlog 250 pcs, serta kasus nol unit. Jalankan `npx --no-install tsx --test tests/unit/weeklyPlanScheduledCreate.test.ts` dari `backend`. Pastikan tes baru menangkap kekurangan.
- [ ] Ambil kalender, part, dan WorkArea dari konteks transaksi yang juga menerbitkan rencana. Kunci PN dalam urutan stabil dan validasi part aktif, bukan placeholder, punya packaging dan WorkArea valid, serta Assy Robot G sebelum rencana ditulis. Pertahankan pelindung readiness. Tangani `P2002` berdasarkan constraint ID permintaan, nomor rencana, atau slot; tangani `P2034` dengan retry terbatas dan konflik yang dapat ditindaklanjuti.
- [ ] Untuk aksi Buat yang sudah dikonfirmasi Admin, catat persetujuan backlog otomatis pada History saat sebagian unit dapat diterbitkan. Terbitkan unit yang muat saja dan tampilkan backlog. Jika tidak ada unit, kembalikan `STAGE4_NOT_READY` dengan alasan `NO_RELEASABLE_UNITS`, tanpa commit. Pertahankan syarat alasan eksplisit pada jalur persetujuan manual.
- [ ] Jalankan ulang tes fokus. Buktikan respons replay punya bentuk ringkasan yang sama dan tidak membuat unit baru. Pastikan kegagalan invalidasi data tidak meninggalkan draft parsial.

### Task 3: Preview dan rekonsiliasi edit aman — 35 menit

**File:** `backend/src/routes/weeklyPlan.ts`, `backend/src/routes/production.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/weeklyPlanQueueReconciliation.ts`, `backend/tests/unit/weeklyPlanQueueReconciliation.test.ts`, `backend/tests/unit/weeklyPlanScheduledEditScope.test.ts`, `backend/tests/unit/weeklyPlanScheduledEditTransaction.test.ts`.

**Kontrak:** Preview tetap baca-saja. Simpan memakai `revision` dan `previewFingerprint`; konflik mengembalikan `409` dengan alasan, PN, tanggal, dan shift bila tersedia.

- [ ] Tambahkan kasus RED: dua unit 10 pcs pada slot sama, unit menunggu punya nomor lebih kecil, satu unit sudah tercetak. Turun dari dua ke satu harus mengarsipkan unit menunggu. Tambahkan kasus pengurangan di bawah jumlah terkunci, jadwal lama tanpa tautan, rencana approved yang belum pernah rilis, status cetak berubah selama simpan, WorkArea berubah setelah preview, sengketa slot, dan pemulihan unit yang diarsipkan oleh edit.
- [ ] Jalankan `npx --no-install tsx --test tests/unit/weeklyPlanQueueReconciliation.test.ts tests/unit/weeklyPlanScheduledEditScope.test.ts tests/unit/weeklyPlanScheduledEditTransaction.test.ts` dari `backend`. Pastikan tes baru gagal pada kondisi yang dimaksud.
- [ ] Pastikan rencana telah dirilis dan cocokkan unit snapshot tersimpan dengan bukti slot/antrean. Tolak edit bila kepemilikan unit lama tidak terbukti; jangan membuat ulang unit yang tidak tertaut. Di tiap slot dan ukuran, cocokkan unit terkunci lebih dulu. Kunci baris antrean dan verifikasi state serta waktu setelah kunci diperoleh; tolak revisi jika perubahan menyentuh unit terkunci atau menghasilkan jadwal kosong.
- [ ] Gunakan validasi pilot Task 2 dalam transaksi edit. Ikat kondisi Master Data dan WorkArea yang memengaruhi kelayakan ke fingerprint. Tangani bentrok slot sebagai `WEEKLY_PLAN_SCHEDULE_CONFLICT`. Blokir pemulihan/pembatalan umum pada antrean yang dikelola slot Weekly Plan; pertahankan alur antrean lain.
- [ ] Jalankan ulang tes fokus. Buktikan preview tidak menulis. Pada simpan, hanya selisih yang bisa diedit berubah; revisi, snapshot, dan History commit bersama. Konflik meninggalkan semuanya utuh, termasuk stok dan hasil cetak.

### Task 4: Form, daftar, dan detail Weekly Plan — 25 menit

**File:** `frontend/src/lib/weeklyPlanFormState.ts`, `frontend/src/lib/savedPlanView.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanFormPage.tsx`, `frontend/src/pages/production/WeeklyPlanListPage.tsx`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, `frontend/tests/weeklyPlanFormFlow.test.ts`, `frontend/tests/weeklyPlanWorkspace.test.ts`.

**Kontrak:** `active === false` berarti data historis; `active` yang tidak ada tetap dibaca sebagai aktif untuk data lama. Alokasi tersimpan dan preview tetap terpisah.

- [ ] Tambahkan kasus RED: buka kembali rencana setelah PN dihapus dan periode dipendekkan; form, Qty Collect, dan alokasi aktif hanya memakai baris aktif. Uji campuran/nonpilot saat gate menyala, kegagalan baca status gate, kegagalan simpan yang mempertahankan isian, dan preview A yang tiba setelah preview B.
- [ ] Jalankan `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanFormFlow.test.ts tests/weeklyPlanWorkspace.test.ts` dari `frontend`. Pastikan tes baru gagal pada perilaku yang ditargetkan.
- [ ] Gunakan baris aktif pada form, detail, agregat daftar, status rilis, dan payload berikutnya. Pertahankan baris nonaktif untuk History. Jadikan nomor hanya-baca saat Edit. Arahkan Buat ke jadwal satu klik hanya jika part seluruhnya Assy Robot G dan server mengizinkan. Pertahankan Simpan Draft untuk nonpilot/campuran; kegagalan membaca gate tidak boleh diam-diam mengubah tindakan Buat Jadwal menjadi Simpan Draft.
- [ ] Gunakan `requestId` dan payload awal untuk retry setelah respons tidak diketahui. Hanya setelah server mengonfirmasi permintaan awal ditolak tanpa commit, izinkan koreksi dikirim dengan ID baru. Tampilkan alasan konflik berdasarkan respons API. Cegah simpan dengan preview usang, belum siap, atau gagal; tampilkan backlog terpisah.
- [ ] Jalankan ulang tes fokus. Verifikasi dengan respons mock bahwa Buat sukses menuju detail **Siap / Terjadwal**, dan Edit memakai snapshot aktif terbaru. Gunakan tes perilaku untuk urutan respons dan data yang dipertahankan.

### Task 5: Refresh batas shift Jakarta — 20 menit

**File:** `frontend/src/contexts/QueueContext.tsx`, `frontend/src/lib/queueScheduleRefresh.ts`, `frontend/tests/queueRealtime.test.ts`, `frontend/tests/queueScheduleRefresh.test.ts`, `backend/tests/unit/queueAccess.test.ts`.

- [ ] Tambahkan kasus RED dengan respons yang dapat ditunda: request lama mulai 20.29.59 WIB dan kembali setelah respons Shift 2. Daftar Shift 2 harus tetap tampil. Ulangi pada 07.30 WIB, tab tersembunyi lalu dibuka, dan refresh gagal. Gunakan clock dan respons mock.
- [ ] Jalankan tes `queueRealtime.test.ts` dan `queueScheduleRefresh.test.ts` dari `frontend`, serta `queueAccess.test.ts` dari `backend` dengan runner yang sama seperti tugas sebelumnya. Konfirmasi kasus respons lama gagal pada kode awal.
- [ ] Pada batas shift, sembunyikan item pilot lama, buang respons dari generasi shift sebelumnya seluruhnya, lalu pakai respons valid dari refresh. Jangan menimpa hasil baru dengan respons lama yang sudah disaring. Pertahankan item legacy. API tetap menentukan tanggal produksi Shift 2 setelah tengah malam serta memeriksa shift akun, WorkArea, dan User Skill.
- [ ] Jalankan ulang tes fokus. Buktikan operator tidak melihat jadwal masa depan dan Admin/Leader tetap bisa melihat **Terjadwal**.

### Task 6: Verifikasi menyeluruh dan review akhir — 25 menit

- [ ] Jalankan `npm test`, `npm run typecheck`, dan `npm run build` dari `backend` dan `frontend`. Catat hasil lengkap: **100% tes lulus, 0 gagal, 0 skip baru**, serta semua perintah keluar dengan kode `0`.
- [ ] Jalankan `git diff --check`; periksa juga file baru yang belum dilacak. Cek diff terhadap setiap temuan audit dan fokus review. Masukkan bukti per kasus, status, dan menit aktual ke laporan.
- [ ] Pastikan kasus Duplikat Buat, rollback antrean hari kedua, edit setelah hapus PN/tanggal, klaim cetak bersamaan, pekerjaan lewat, dan pergantian shift punya bukti tes. Jangan tandai selesai jika ada temuan kritis/penting terbuka atau persyaratan tanpa bukti.
- [ ] Catat kesiapan kode dan kesiapan operasional secara terpisah. Tes mock tidak membuktikan transaksi, printer, atau cutover pada layanan aktif. Catat migrasi dan UAT operasional sebagai verifikasi terpisah yang menunggu persetujuan.
