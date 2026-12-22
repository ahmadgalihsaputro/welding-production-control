# Weekly Plan Siap dan Antrean Operator — Rencana Implementasi

> **Untuk pelaksana:** Setelah rencana disetujui, gunakan `executing-plans` dan verifikasi setiap tugas sebelum lanjut. Langkah memakai checkbox.

**Goal:** Admin membuat jadwal Assy Robot G dalam satu langkah, bisa mengeditnya dengan preview otomatis, dan operator hanya melihat pekerjaan untuk tanggal produksi dan shift aktif.

**Architecture:** Gunakan kalkulasi, snapshot, dan klaim slot yang sudah ada. Simpan rencana, perubahan antrean, dan History dalam satu transaksi. Terapkan batas tanggal dan shift di API antrean, lalu sinkronkan tampilan saat batas shift tercapai.

**Tech Stack:** TypeScript, Express, Prisma/PostgreSQL, React, `node:test`.

**Spec:** [Alur yang disepakati](#alur-yang-disepakati) di bawah. [Desain pilot Robot G](../spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md) tetap menjadi acuan untuk stok, akses kerja, dan aktivasi. Alur satu klik menggantikan langkah rilis manual pada desain lama untuk lingkup ini.

## Alur yang disepakati

- Admin mengisi periode, part number, dan Qty Collect. **Buat Rencana** langsung menghitung, menyimpan, dan menerbitkan alokasi per tanggal produksi dan shift. Hasil sukses terlihat sebagai **Siap / Terjadwal**, tanpa status Draft atau langkah Hitung Preview dan Rilis terpisah. Jika penyimpanan gagal, pertahankan isian form agar bisa dikoreksi.
- **Edit** langsung menampilkan alokasi tersimpan. Perubahan tanggal, part number, atau kuantitas memicu preview otomatis. **Simpan Perubahan** menerapkan revisi dan selisih antreannya; membuka form atau melihat preview tidak menulis data.
- Admin boleh menyesuaikan antrean shift mendatang dan shift yang sedang berjalan jika item masih menunggu, belum dimulai, dan belum diproses cetak. Pertahankan pekerjaan pada shift yang sudah lewat, pekerjaan yang sudah dimulai, dan pekerjaan dengan hasil cetak yang sedang diproses, belum pasti, atau sudah tercatat.
- Di **Antrean Assy operator**, hanya pekerjaan Weekly Plan dengan **tanggal produksi aktif dan shift aktif** yang boleh muncul. Jangan tampilkan pekerjaan shift berikutnya, tanggal berikutnya, atau yang sudah lewat. Shift 2 setelah tengah malam tetap milik tanggal produksi saat shift itu mulai, berdasarkan jam Jakarta.
- Admin dapat melihat jadwal seluruh periode. Akses operator tetap tunduk pada WorkArea, User Skill, dan shift akun.

## Batas dan keputusan desain

- Lingkup awal: rencana khusus Assy Robot G. Jangan ubah perilaku rencana campuran, Sub Assy, supplier, atau item antrean historis di luar pilot. Jangan menerbitkan draft lama secara massal.
- Pertahankan Qty Collect per tanggal, aturan pembulatan box dan pembagian shift yang sudah ada, serta backlog pada tanggal asal. Tampilkan backlog terpisah; hanya Kanban yang teralokasi masuk antrean. Jika tidak ada alokasi yang bisa diterbitkan, jangan beri status **Siap**.
- Publikasi langsung dari aksi simpan memakai transaksi yang sama dengan rencana; proses terpisah yang menunggu tanggal tidak diperlukan. Tanggal dan shift menentukan kapan item terlihat dan dapat dikerjakan setelah diterbitkan.
- Uji dengan mock dan pemeriksaan baca-saja pada `wpc/public`. Jangan menjalankan fixture yang menulis ke DB aktif. Aktivasi operasional serta penanganan draft lama memerlukan persetujuan terpisah.

## Fokus verifikasi

- Respons hilang lalu permintaan buat diulang: satu rencana, satu set Kanban.
- Edit berbarengan dengan klaim cetak atau perubahan baseline: konflik, tanpa perubahan parsial.
- Saat Shift 2 melewati tengah malam, pekerjaan tetap milik tanggal produksi yang benar; setelah pergantian shift, daftar lama tidak bocor ke operator.
- Respons preview yang terlambat tidak boleh menimpa preview dari input terbaru.
- Jumlah Kanban tersedia cocok dengan alokasi, sementara riwayat cetak, stok, dan backlog tetap terjaga.

### Tugas 1 — Buat dan terbitkan jadwal dalam satu transaksi

**File:** `backend/src/routes/weeklyPlan.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/weeklyPlan.ts`; tes `backend/tests/unit/stage4HardGate.test.ts` dan tes HTTP dengan Prisma mock.

**Kontrak:** `POST /api/weekly-plan/scheduled` khusus Admin, menerima `WeeklyPlanCreateInput` dan `requestId` yang stabil untuk retry. Sukses mengembalikan rencana terbit dan ringkasan alokasi. `POST /api/weekly-plan` mempertahankan kontrak lama.

- [x] Tambahkan tes gagal: satu klik membuat empat hari jadwal, satu baris per Kanban dengan PN/tanggal/shift yang tepat. Uji retry bersamaan, `requestId` sama dengan isian berbeda, konflik slot antar-rencana, data wajib belum siap, dan kegagalan pada hari kedua.
- [x] Jalankan tes fokus dan pastikan kegagalan berasal dari kontrak baru yang belum tersedia.
- [x] Gunakan kalkulasi dan validasi pilot yang ada. Simpan identitas permintaan bersama hasil, alokasi, status, klaim slot, antrean, dan History. Permintaan berulang dengan isi sama harus mengembalikan hasil publikasi awal tanpa menulis ulang. Gunakan batas aktivasi server yang berlaku.
- [x] Jalankan kembali tes. Verifikasi tidak ada draft parsial, saldo stok baru, atau Kanban ganda ketika publikasi gagal atau diulang.

### Tugas 2 — Preview otomatis dan revisi aman untuk rencana siap

**File:** `backend/src/routes/weeklyPlan.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/weeklyPlanReleaseSnapshot.ts`, `backend/src/lib/queueAccess.ts`; tes HTTP dengan Prisma mock dan tes aturan antrean.

**Kontrak:** `POST /api/weekly-plan/:id/edit-preview` menerima `WeeklyPlanPatchInput` untuk kalkulasi tanpa tulis. `PATCH /api/weekly-plan/:id/scheduled` menerima isian yang sama dan `previewFingerprint` dari hasil terkini, lalu mengembalikan revisi yang sudah terbit. Konflik mengembalikan `409` beserta PN, tanggal, shift, dan alasan bila tersedia.

- [x] Tambahkan tes gagal untuk penambahan/pengurangan Kanban yang masih menunggu pada shift aktif dan mendatang. Uji edit saat cetak mulai, pengurangan di bawah jumlah yang sudah diproses, shift lewat, versi rencana usang, dan perubahan Master Data sejak preview.
- [x] Jalankan tes fokus dan pastikan kegagalan mencerminkan batas edit yang belum tersedia.
- [x] Hitung perubahan per PN/tanggal/shift dari revisi dan snapshot yang diterbitkan; pertahankan Kanban yang masih cocok. Tambah atau arsipkan hanya selisih yang dapat diedit, dengan pemeriksaan status di transaksi yang sama. Pertahankan relasi hari, slot, dan item yang diperlukan untuk riwayat. Tolak seluruh perubahan jika menyentuh bagian terkunci; tampilkan alasan agar Admin bisa mengoreksi input.
- [x] Jalankan kembali tes. Pastikan revisi, History, snapshot, dan antrean berubah bersama; tidak ada perubahan pada stok atau hasil cetak.

### Tugas 3 — Hubungkan alur Buat dan Edit ke UI

**File:** `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanFormPage.tsx`, `frontend/src/pages/production/WeeklyPlanListPage.tsx`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`; tes `frontend/tests/weeklyPlanFormFlow.test.ts` dan `frontend/tests/weeklyPlanWorkspace.test.ts`.

- [x] Tambahkan tes gagal: satu aksi Buat mengarah ke detail **Siap / Terjadwal**; buka Edit langsung menampilkan alokasi tersimpan; perubahan input memicu preview terbaru; respons lama diabaikan; kegagalan simpan mempertahankan isian.
- [x] Jalankan `npm test` dari `frontend` dan cek bahwa regresi yang baru gagal pada alur lama.
- [x] Hubungkan aksi Buat ke kontrak publikasi dan Edit ke kontrak revisi. Gunakan snapshot saat form dibuka, lalu tampilkan preview yang dibedakan dari hasil tersimpan. Cegah simpan selama preview terbaru belum tersedia. Gunakan status aktivasi dari backend untuk alur operasional pilot.
- [x] Jalankan kembali tes serta `npm run typecheck`. Cek UI dengan respons mock: tidak ada tombol Hitung Preview yang wajib dilalui untuk membuat atau mengedit jadwal ini.

### Tugas 4 — Batasi Antrean Assy operator ke tanggal dan shift aktif

**File:** `backend/src/lib/queueAccess.ts`, `backend/src/routes/production.ts`, `frontend/src/contexts/QueueContext.tsx`, `frontend/src/pages/production/ProductionQueuePage.tsx`; tes `backend/tests/unit/queueAccess.test.ts` dan tes frontend antrean.

- [x] Tambahkan tes dengan dua tanggal dan dua shift. Pada 21 Desember pukul 10.00 WIB, operator Shift 1 hanya menerima item 21 Desember Shift 1; Admin juga melihat yang mendatang. Ulangi pada 20.30 WIB, setelah tengah malam, dan saat 07.30 WIB. Uji operator tanpa skill, shift akun berbeda, dan layar terbuka melewati batas shift.
- [x] Jalankan tes fokus dan catat aturan yang sudah lulus. Perbaiki hanya celah pada filter API atau refresh tampilan yang terungkap.
- [x] Gunakan `robotGQueueScheduleState` dan `visibleQueueItems` sebagai acuan server. Refresh daftar saat pergantian shift; jangan terus tampilkan item pilot dari shift sebelumnya sambil menunggu respons. Jangan memberi operator bagian **Terjadwal** untuk periode mendatang.
- [x] Jalankan tes fokus, lalu `npm test`, `npm run typecheck`, dan `npm run build` di backend dan frontend, serta `git diff --check`. Sebelum aktivasi terpisah, cocokkan alur UI, API, dan akses cetak dengan waktu Jakarta menggunakan mock.
