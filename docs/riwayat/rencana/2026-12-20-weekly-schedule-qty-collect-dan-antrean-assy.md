# Weekly Schedule — Qty Collect dan Antrean Assy Robot G Implementation Plan

> **For agentic workers:** Setelah pemilik menyetujui usulan ini, gunakan `executing-plans` untuk menjalankan tugas berurutan. Langkah memakai checkbox.

**Status:** Eksekusi implementasi disetujui pengguna pada 2026-12-20. Aktivasi live tetap memerlukan persetujuan terpisah.

**Goal:** Jadwalkan produksi sesuai Qty Collect per tanggal. Setelah Admin mengonfirmasi jadwal, tampilkan pekerjaan Robot G di Antrean Assy dan buka cetak sesuai tanggal serta shift.

**Architecture:** Backend menghasilkan satu alokasi per PN, tanggal, dan shift dari Qty Collect tersimpan. Aksi final Admin menyimpan snapshot dan membuat pekerjaan Kanban terjadwal. Antrean membaca snapshot yang dirilis; server mengecek kapan dan siapa yang boleh memprosesnya.

**Tech Stack:** TypeScript, React, Express, Prisma/PostgreSQL, `node:test`.

**Spec:** [Aturan pembagian order](../spesifikasi/2026-12-19-weekly-schedule-order-box-shift-balance-design.md), [desain pilot Robot G](../spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md), dan [rencana Tahap 1–5](2026-12-19-weekly-schedule-robot-g-pilot-tahap-1-5.md). Usulan ini mengubah prioritas hasil harian dan cara konfirmasi rilis pada dokumen lama jika disetujui.

## Apa yang terjadi sekarang

- `Buat Rencana` menyimpan draft dan Qty Collect. `Hitung (Preview)` hanya menghitung hasil shift; `POST /api/weekly-plan/:id/calculate` tanpa `persist` mengembalikan `persistResult: null`. Pesan “belum tersimpan” merujuk pada **hasil alokasi shift**, bukan draft atau Qty Collect.
- `Prasyarat produksi perlu ditinjau` muncul jika hasil hitung mengandung masalah konfigurasi shift/kapasitas, kalender default atau tanggal nonkerja, Cycle Time, packaging, atau prasyarat lain. Audit baca-saja 19 Desember mencatat kedua shift aktif dengan satu operator per shift, S1 lembur 150 menit ditandai oleh kalkulasi yang mengharuskan 200, dan kalender masih `default`. Master Shift menerima 150 karena 200 adalah batas atas pada API saat ini. Audit tidak menemukan Cycle Time atau packaging tidak valid untuk PN berdemand pada `WPP-261219-3OOQ`. Kondisi rencana dan sesi saat ini belum diperiksa lewat DB.
- `Operasi Stage 4 masih terkunci` berarti simpan hasil, setujui, dan rilis tidak tersedia pada UI saat ini (`STAGE4_PERSIST_ACTIVATED = false`). Backend juga menolak operasi dengan HTTP 423 jika `STAGE4_OPERATIONS_ENABLED` tidak aktif. Master Data yang lengkap tidak membuka gate sistem. Perbaikan pesan tertulis pada Tahap 2A, integrasi antrean/scan pada Tahap 4, dan aktivasi pada Tahap 5. Pekerjaan terakhir berhenti setelah Tahap 1.
- Backend sudah memiliki jalur `persist → approve → release`. Hanya `release` membuat satu `QueueItem` per Kanban snapshot dengan line, tanggal produksi, dan shift. Jalur baca antrean produksi tidak menahan item hingga tanggalnya tiba. Otorisasi cetak saat ini mengecek role/area/shift, tanpa guard tanggal produksi untuk pilot. Membuka gate saja belum memenuhi aturan jadwal.

### Reproduksi `75110C000P`

Verifikasi langsung terhadap `computePlanAllocations` dengan fixture 250 pcs, box 25, kedua shift aktif, dan kapasitas cukup. Tidak memakai DB.

| Tanggal | Qty Collect | S1 sekarang | S2 sekarang | Total sekarang | S1 usulan | S2 usulan |
|---|---:|---:|---:|---:|---:|---:|
| Senin 21/12 | 75 | 25 | 25 | 50 | 50 | 25 |
| Selasa 22/12 | 75 | 25 | 25 | 50 | 50 | 25 |
| Rabu 23/12 | 50 | 25 | 25 | 50 | 25 | 25 |
| Kamis 24/12 | 50 | 75 | 25 | 100 | 25 | 25 |
| **Total** | **250** | **150** | **100** | **250** | **150** | **100** |

`buildWeeklyTargetBoxes` memakai `250 ÷ 4 = 62,5` pcs setiap hari. Rasio 8:7 menghasilkan target 33,33 dan 29,17 pcs; keduanya dibulatkan ke 25. Target dasar 200 pcs, lalu dua box ditambahkan ke S1 pada hari terakhir. Akibatnya Senin dan Selasa kurang masing-masing 25, Kamis lebih 50. Backlog saat ini nol karena kapasitas cukup untuk target kalkulasi, walaupun target per tanggal tidak menutup Qty Collect. Kartu shift meneruskan angka dari engine. Hasil sesuai spesifikasi rata mingguan lama, tetapi tidak sesuai kebutuhan agar Qty Collect tiap tanggal terpenuhi.

## Keputusan yang diusulkan

1. **Target Qty Collect per tanggal.** Pertahankan angka tersimpan. Jika target sudah kelipatan box, alokasikan persis total itu jika kapasitas cukup. Jika ada sisa, bulatkan target tanggal itu ke box utuh minimum yang menutup Qty Collect, dan tampilkan selisih pembulatan. Bagi jumlah box memakai bobot 8:7; bulatkan jatah box S1 dengan half-up dan beri sisanya ke S2. Jika hanya satu shift aktif, beri seluruh box ke shift tersebut. Nol tetap nol. Kapasitas kurang, tanggal nonkerja, atau Master Data tidak valid tetap menghasilkan kekurangan yang dapat dilacak. Tidak memindahkan target ke Kamis atau tanggal lain tanpa keputusan eksplisit. Konsekuensi: contoh lama 1.170 dan 1.365 pcs tidak lagi wajib menghasilkan 1.248 dan 1.404 pcs jika Qty Collect harian sudah kelipatan box. Perbarui ekspektasi lama secara eksplisit setelah disetujui; jangan ubah data historis.
2. **Terbitkan seluruh jadwal langsung dari satu aksi final.** Rekomendasi `Simpan & Jadwalkan ke Antrean Assy` setelah Admin melihat hasil. Aksi ini menyimpan alokasi dan merilis pekerjaan terjadwal sekali, dengan validasi dan persetujuan overload bila diperlukan. Draft tetap aman diedit. Langsung menerbitkan dari `Buat Rencana` akan menerbitkan draft sebelum diperiksa; membuat item baru lewat job tepat pada tanggal kerja menambah risiko jadwal terlambat atau duplikat.
3. **Pisahkan visibilitas jadwal dari hak cetak.** Admin/Leader melihat 21–24/12 sejak rilis di bagian `Terjadwal`. Operator melihat pekerjaan aktif sesuai tanggal produksi dan shift, setelah lolos role/User Skill. Sebelum tanggal atau awal shift, cetak/jalankan/selesaikan ditolak UI dan server, termasuk tanggal depan untuk Admin. Gunakan waktu server Asia/Jakarta. Tetapkan kebijakan pekerjaan melewati shift atau hari dan kewenangan pengecualian secara terpisah.
4. **Lembur S1.** Rekomendasi konsisten dengan Master Shift: 200 adalah maksimum, sehingga 150 valid dan kapasitas memakai nilai 150 yang tersimpan. Jika aturan operasional memang mewajibkan tepat 200, pertahankan validasi itu dan tampilkan alasan spesifik. Tidak mengubah Master Data untuk menghilangkan pesan.

## Ketentuan bersama

- Implementasikan setelah tes gagal menegaskan kontrak baru. Permintaan pengguna mengizinkan eksekusi rencana ini; tidak mengizinkan aktivasi live.
- Pertahankan Qty Collect historis, snapshot resmi, audit/revisi, stok, dan jalur nonpilot. User Skill menentukan kelayakan mengerjakan PN; kapasitas tetap dari shift, tanpa menaksir jatah operator per line.
- Uji tulis hanya pada DB terisolasi setelah guard dan preflight lolos. Tidak ada perubahan DB live, Master Data, stok, atau gate. Jangan commit, push, merge, atau rebase.
- Aktivasi pilot memerlukan persetujuan terpisah dan perubahan sumber antrean serta perilaku scan Robot G dalam satu cutover.

## Review Focus

- Target 0, target bukan kelipatan box, hanya satu shift aktif, tanggal nonkerja, kapasitas kurang, dan packaging berbeda antar-PN tidak boleh menggeser Qty Collect.
- Snapshot yang dirilis harus sesuai revisi preview yang dikonfirmasi. Konflik edit, dua klik, dan rencana yang bertabrakan tidak boleh membuat pekerjaan ganda.
- Semua jalur yang dapat mencetak, menjalankan, atau menyelesaikan item pilot memakai guard yang sama. Uji pergantian tanggal/shift Jakarta dan pemanggilan API langsung.
- Draft, hasil belum terbit, dan jadwal terbit harus berbeda di UI. Satu masalah konfigurasi muncul sekali dengan nilai aktual dan tindakan yang jelas.
- Antrean lama, scan ulang, spool gagal, serta alur Sub Assy/supplier harus teruji sebelum pilot diaktifkan.

### Task 1: Koreksi alokasi per tanggal

**File:** `backend/src/lib/productionPlanningCore.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/tests/unit/productionPlanningCore.test.ts`, `frontend/src/lib/partShiftView.ts`, `frontend/tests/partShiftView.test.ts`.

- [x] Tulis regresi `75110C000P` yang mengharapkan S1/S2 `[[50,25],[50,25],[25,25],[25,25]]`, total harian `[75,75,50,50]`, 10 Kanban, total 250 pcs, backlog nol. Jalankan tes fokus dan pastikan gagal dengan hasil `[50,50,50,100]`.
- [x] Kunci tes untuk 0 pcs, sisa pembulatan, satu shift, beberapa PN, tanggal nonkerja dan kapasitas kurang pada 21/12. Jika 75 pcs hanya muat 50 pcs pada tanggal itu, 25 pcs dilaporkan sebagai belum teralokasi pada 21/12, tanpa pindah otomatis ke 24/12. Perbarui ekspektasi lama yang bergantung pada rata mingguan hanya setelah aturan disetujui.
- [x] Gunakan `PlanningDayInput.customerCollectQty` untuk membentuk target box per PN/tanggal di `computePlanAllocations`. Jalur frontend tetap membaca hasil kalkulasi dari backend. Verifikasi Qty Collect historis tidak berubah saat rencana dibuka atau dihitung.

### Task 2: Jelaskan status yang bisa ditindaklanjuti

**File:** `backend/src/services/productionPlanning.service.ts`, `backend/src/routes/weeklyPlan.ts`, `frontend/src/types/index.ts`, `frontend/src/lib/approvalReleaseView.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, `backend/tests/unit/stage4HardGate.test.ts`, `frontend/tests/weeklyPlanStage4Phase6.test.ts`.

- [x] Uji kalkulasi draft sukses, Shift 1 menyimpan 150 menit, kalender default, Master Data PN tidak valid, gate sistem saja, dan kombinasi blocker. Ikuti kontrak `readinessDetails` pada Tahap 2A untuk meneruskan nilai dan kode, tanpa mengurai pesan bebas.
- [x] Tampilkan status dekat aksi: `Draft tersimpan`, `Hasil hitung belum dikirim ke Antrean Assy`, atau `Sudah dijadwalkan`. Saat penjadwalan belum dibuka, jelaskan efeknya dalam satu pesan. Jangan menampilkan “Stage 4” atau menyebut Master Data bermasalah bila penyebabnya hanya izin sistem. Tunjukkan masalah shift, kalender, Cycle Time, atau packaging yang benar, masing-masing sekali.
- [x] Setelah aturan lembur disetujui, samakan validasi kalkulasi dengan aturan Master Shift. Untuk opsi maksimum, uji 0/150/200 valid dan 201 ditolak untuk S1; kapasitas memakai angka aktual. Tetap tampilkan peringatan kalender fallback pada rencana yang memang menggunakannya.

### Task 3: Jadwalkan dan batasi eksekusi Robot G

**File:** `backend/src/routes/weeklyPlan.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/weeklyPlanReleaseSnapshot.ts`, `backend/src/lib/queueAccess.ts`, `backend/src/routes/production.ts`, `backend/src/routes/printing.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, `frontend/src/pages/production/ProductionQueuePage.tsx`, `backend/tests/db/stage4ApprovalReleaseHttp.test.ts`, `backend/tests/unit/queueAccess.test.ts`.

- [x] Uji draft dan preview tidak membuat antrean. Setelah aksi final, Antrean Assy Robot G membaca sepuluh unit 25 pcs dengan jumlah per shift/tanggal persis seperti tabel. Uji 20/12 item 21/12 terlihat sebagai `Terjadwal` untuk Admin/Leader, tanpa cetak. Uji 21/12 Shift 1 menangani dua unit S1; unit S2 tetap terkunci hingga jadwalnya. Semua item 22–24/12 tetap terkunci sebelum waktunya.
- [x] Gunakan kembali validasi, snapshot, dan mapping rilis yang ada. Aksi final memakai revisi yang dikonfirmasi, menulis penjadwalan sebagai transaksi, dan dapat diulang tanpa membuat item atau event audit ganda. Uji penolakan revisi lama, duplikasi antar-rencana, dan kegagalan insert di tengah transaksi. Jangan kirim backlog.
- [x] Terapkan pemeriksaan jadwal di server pada antrean operator dan jalur label, spool cetak, serta mutasi status yang relevan. Gunakan tanggal produksi dan shift item, role, dan User Skill PN eksplisit. Uji tanggal depan, shift salah, operator tanpa skill, serta batas shift malam. Bedakan item terjadwal dari item aktif dalam UI. Jangan ubah perilaku antrean historis/nonpilot.

### Task 4: Verifikasi stok, scan, dan cutover

**File:** `backend/src/lib/scan.ts`, `backend/src/routes/scan.ts`, `backend/src/lib/queuePrint.ts`, `backend/tests/db/scanCollect.test.ts`, `backend/tests/db/scanIdempotency.test.ts`, `backend/tests/unit/queuePrintFinalize.test.ts`, `PROGRESS.md`, `NEXT-STEP.md`.

- [ ] Di DB uji, buktikan rilis tidak mengubah stok. Scan collect Robot G mengurangi stok sekali tanpa menciptakan perintah shift berikutnya. Cetak Kanban hasil produksi yang berhasil tetap menambah stok sekali. Uji retry dan spool gagal tanpa duplikasi.
- [ ] Jalankan tes unit frontend/backend, typecheck, build, tes DB terjaga, dan browser UAT dengan printer stub. Cocokkan Qty Collect, snapshot, antrean, History, dan ledger per tanggal/shift. Catat hasil dan batasnya pada `PROGRESS.md` dan `NEXT-STEP.md`.
- [ ] Sebelum cutover, sepakati penanganan antrean lama, konflik antar-rencana, pekerjaan lewat shift, kalender resmi, dan skill operator. Minta persetujuan aktivasi terpisah setelah bukti UAT lengkap.

**Status verifikasi 2026-12-20:** Task 1–3 selesai dan diuji. Task 4 punya bukti DB untuk release tanpa gerak stok, scan Robot G Store Out/idempotensi, serta print finalize/replay. Browser UAT dan HTTP spool-failure dengan printer stub belum dijalankan karena UAT target DB tidak cocok dengan DB yang diproof dan browser hanya `about:blank`; lihat `PROGRESS.md` dan `NEXT-STEP.md`. Gate live tetap tertutup.
