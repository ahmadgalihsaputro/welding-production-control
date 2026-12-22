# Weekly Schedule Assy Robot G — Tahap 1–5 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Rencana saja. Semua langkah implementasi, pengujian, dan aktivasi pilot masih tertunda.

**Goal:** Menyiapkan pilot Robot G dari tampilan rencana mingguan sampai antrean Assy dan verifikasi stok, dengan bukti lulus per tahap.

**Architecture:** Tahap 1–3 memperbaiki tampilan, diagnosis, dan riwayat tanpa mengganti sumber antrean. Tahap 4 menguji rilis snapshot dan scan pengurang stok secara terisolasi. Tahap 5 memisahkan UAT, persetujuan, dan pergantian alur operasional.

**Tech Stack:** TypeScript, React, Express, Prisma/PostgreSQL, `node:test`, dan runtime UAT yang sudah ada.

**Spec:** [Desain pilot Weekly Schedule Assy — Robot G](../spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md).

## Ketentuan bersama

- Pekerjaan saat ini berhenti di dokumen. Jangan mengubah kode, database, Master Data, stok, atau gate berdasarkan dokumen ini saja.
- Satu rencana dapat memuat PN Assy terdaftar lintas line; filter topbar tidak mengubah cakupan. Pergantian alur operasional hanya untuk Robot G.
- Pertahankan angka kalkulasi, Qty Collect historis, dan mekanisme stok. Jangan gunakan jumlah akun terampil sebagai jatah operator atau kapasitas produksi per line.
- Semua tes tulis menggunakan DB uji terisolasi dan fixture milik pengujian. Jalankan `npm run test:db:preflight` di `backend/` dengan `WPC_TEST_DB=1` dan `WPC_TEST_DATABASE_URL` yang sudah disetujui. Nama DB harus `wpc_test_*`, alamat loopback, dan identitas koneksi aplikasi harus cocok. Jangan memakai `wpc`, kredensial live, printer produksi, atau menghapus data di luar fixture.
- Pada tiap tugas, tulis regresi, lihat gagal sesuai kondisi awal, lalu implementasikan dan jalankan ulang. Run `npm test`, `npm run typecheck`, dan `npm run build` dari paket yang berubah. Tahap dengan perubahan data wajib menjalankan `npm run test:db` dari `backend/` setelah preflight. Catat bukti dan `git diff --check` di `PROGRESS.md`; catat langkah berikutnya di `NEXT-STEP.md`.
- Rilis, perubahan scan, dan migrasi live membutuhkan persetujuan masing-masing. Bukti lulus di DB uji tidak membuka gate produksi.

## Peta tahap

| Tahap | Hasil | Syarat untuk maju |
| --- | --- | --- |
| [1. Tampilan detail](#tahap-1--ringkasan-dan-alokasi-per-shift) | Kartu ringkasan dan alokasi per tanggal/shift/line | Angka identik dan tampilan lulus uji skala |
| [2. Warning dan User Skill](#tahap-2--warning-dan-user-skill) | Alasan jelas dan daftar operator yang memiliki skill PN | Pesan sesuai data; akses daftar dibatasi |
| [3. History](#tahap-3--history-per-revisi) | Jejak perubahan draft dan tindakan operasional | Tiap revisi sukses terekam tepat sekali |
| [4. Antrean dan scan](#tahap-4--antrean-assy-dan-scan-pengurang-stok) | Robot G dari snapshot rencana; scan tetap mengurangi stok | Jadwal, akses, antrean, dan ledger cocok di DB uji |
| [5. UAT dan aktivasi](#tahap-5--uat-dan-aktivasi-robot-g) | Bukti ujung-ke-ujung dan prosedur pemulihan | UAT lulus dan keputusan aktivasi terpisah tercatat |

## Tahap 1 — Ringkasan dan alokasi per shift

Rincian tugas, file, antarmuka, dan perintah ada di [rencana teknis Tahap 1](2026-12-19-weekly-schedule-robot-g-pilot-tahap-1.md).

- [ ] Pertahankan Qty Collect dan History. Ringkasan cukup kartu; hapus tab Alokasi Harian dan Backlog. Tampilkan `Belum teralokasi` hanya bila saldo positif.
- [ ] Tampilkan kartu Shift 1 dan Shift 2, masing-masing dengan tab tanggal, grup line, `Part Number | Pcs | Kanban | Total jam`, dan total jam line. Pakai angka preview atau snapshot tersimpan; tampilkan `—` jika data historis tidak membuktikan jam per PN.
- [ ] **Uji:** 3 dari 5 PN Robot G tampil di shift/tanggal yang sesuai; fixture `78/39/39` pcs, `2/1/1` Kanban, `60/30/15` menit memberi subtotal `105` menit. Uji 5/6 hari, tanggal kosong dan libur, snapshot tanpa rincian, topbar berbeda, layar 320–375 px, dan 33 line/330 PN. Kedua pilihan tanggal independen; pencarian tidak menurunkan subtotal line.
- [ ] **Lulus jika:** kuantitas dan jadwal historis tidak berubah, daftar mudah dibaca, tidak ada request persist/approve/release, dan regresi frontend lulus.

## Tahap 2 — Warning dan User Skill

### 2A. Tampilkan alasan yang bisa ditindaklanjuti

**File:** `backend/src/services/productionPlanning.service.ts`, `backend/src/routes/weeklyPlan.ts`, `frontend/src/types/index.ts`, `frontend/src/lib/approvalReleaseView.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`.

**Kontrak usulan:** respons kalkulasi menambah `readinessDetails?: WeeklyPlanReadinessDetail[]`. Rincian bertipe mencakup `code` dan field relevan seperti `shift`, `actualOvertimeMinutes`, `expectedOvertimeMinutes`, `partNumber`, atau `date`. Pertahankan `readinessBlockers` dan aturan penolakan saat ini. Frontend memetakan kode ke pesan dan tautan pengaturan; jangan mengurai angka dari teks bebas.

- [ ] **Uji merah:** `backend/tests/unit/stage4HardGate.test.ts` dan `frontend/tests/weeklyPlanStage4Phase6.test.ts` mencakup dua shift aktif, kalender default, lembur Shift 1 `150` vs pemeriksaan `200` menit, dan gate tertutup tanpa masalah konfigurasi. Assert angka `150` dan `200` muncul pada penyebab yang tepat; kalender muncul sekali; gate tidak dilabeli Master Data kurang. Uji fallback respons lama tanpa `readinessDetails`, PN dengan Cycle Time/packaging kurang, dan hasil preview baru yang gagal tanpa membuang hasil sebelumnya.
- [ ] **Perbaikan:** tampilkan status simulasi dekat `Hitung`; status rilis menjelaskan bahwa hasil belum bisa disimpan/disetujui/dikirim. Pisahkan tautan Shift, Kalender Produksi, Cycle Time, dan Packaging. Jika pemilik kemudian memastikan `200` adalah batas atas, uji dan selaraskan aturan pemeriksaan secara terpisah: `0`, `150`, `200` diterima; `201` ditolak. Jika `200` wajib, pertahankan blocker dan jelaskan kewajiban itu. Jangan mengganti nilai pada DB.
- [ ] **Verifikasi fokus:** dari `backend/`, `node --import=tsx --test tests/unit/stage4HardGate.test.ts tests/unit/stage4Calendar.test.ts`. Dari `frontend/`, `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanStage4Phase6.test.ts tests/weeklyPlanPreview.test.ts`. Ulangi dengan browser melalui preview baca-saja; aturan operasional tetap tertutup.

### 2B. Tampilkan operator berkualifikasi untuk PN Robot G

**File:** `backend/src/routes/weeklyPlan.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanShiftCards.tsx`. **Tes:** `backend/tests/db/weeklyPlan.test.ts` dan tes komponen/halaman `frontend/tests/weeklyPlanWorkspace.test.ts`.

**Kontrak usulan:** `GET /api/weekly-plan/:id/eligible-operators` khusus Admin, mengembalikan `items: { partNumber: string; operators: { id: string; name: string }[] }[]` untuk PN Assy Robot G yang ada di rencana. `getWeeklyPlanEligibleOperators(planId)` memanggil endpoint tersebut ketika rincian skill dibuka.

- [ ] **Uji merah:** operator aktif `operator_assy` atau `operator_both` dengan skill PN tepat muncul. Operator nonaktif, salah role, skill PN lain, atau WorkArea saja tidak muncul. PN di luar rencana dan kolom identitas sensitif tidak ikut respons; akses tanpa izin ditolak. PN tanpa skill memiliki daftar kosong, bukan fallback seluruh line. Uji operator terampil yang sedang berada di shift lain tetap tercantum sebagai *berkualifikasi*, tanpa label bertugas. Uji kegagalan baca daftar tidak mengubah hasil kartu.
- [ ] **Perbaikan:** gunakan `UserPartSkill` eksplisit dan status akun dari sumber yang sama dengan pengaturan user. Ambil data dalam satu query terlingkup; tampilkan `Belum ada User Skill untuk PN ini` saat kosong. Penolakan saat cetak/selesai berdasarkan shift efektif diuji di Tahap 4, bukan diproyeksikan ke roster masa depan.
- [ ] **Lulus jika:** tes HTTP terisolasi dan frontend lulus, data skill sesuai fixture, dan tidak ada penambahan skill atau perubahan kapasitas. Tahap berikutnya membutuhkan pemetaan skill resmi untuk UAT, bukan akun fiktif pada DB live.

## Tahap 3 — History per revisi

**File:** `backend/src/routes/weeklyPlan.ts` (create/edit/cancel), `backend/src/services/productionPlanning.service.ts` (persist/overwrite/approve/release), `backend/src/lib/weeklyPlanHistory.ts` (usulan baru), `backend/prisma/schema.prisma` dan migrasi aditif yang ditinjau terpisah, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`.

**Kontrak usulan:** `WeeklyPlanHistoryEvent` menyimpan `planId`, `revision`, `action`, `occurredAt`, `actorId`, `actorName`, dan `changes`. Satu event per `(planId, revision)`. `GET /api/weekly-plan/:id/history` khusus Admin mengembalikan `items`, `page`, `take`, dan `total`, urutan revisi terbaru dahulu. `changes` menyimpan nilai sebelum/sesudah untuk periode, catatan, PN, dan Qty Collect per tanggal; simpan/timpa/approve/release mencatat ringkasan hasil, bukan salinan seluruh snapshot.

- [ ] **Uji merah:** di `backend/tests/db/weeklyPlan.test.ts`, buat revisi 1; ubah Qty Collect PN yang sama dari `100` ke `72` pada satu tanggal dan catatan; assert event revisi 2 dengan pelaku, waktu, nilai sebelum/sesudah, serta tidak ada diff untuk tanggal yang tidak berubah. Uji tambah/hapus PN dan perubahan periode. Dua PATCH dengan revisi sama menghasilkan satu perubahan sukses dan satu `409`; assert hanya satu event untuk revisi baru.
- [ ] **Uji merah transaksi:** tes kegagalan write audit membuat perubahan utama rollback. Di `stage4PersistHttp.test.ts` dan `stage4ApprovalReleaseHttp.test.ts`, assert simpan, timpa, approve, rilis, serta cancel yang sukses tercatat sekali; preview/gagal/replay tidak membuat event baru. Uji riwayat lintas dua rencana, paging stabil, dan rencana lama tanpa event tetap menunjukkan metadata yang benar.
- [ ] **Perbaikan:** gunakan satu helper untuk mencatat event di transaksi mutasi, setelah revisi terbaru diketahui. Kolom terstruktur dan relasi rencana mencegah pembacaan berdasarkan nama/teks bebas. Pertahankan log audit umum yang sudah dipakai fitur lain. Jangan backfill nilai lama yang tidak bisa dibuktikan. Di frontend, muat halaman event ketika History dibuka; tampilkan metadata historis dan perbedaan revisi tanpa menggandakan event.
- [ ] **Lulus jika:** semua tes DB terisolasi terkait revisi dan operasi lulus, pagination/empty/error History lolos uji browser, dan tidak ada perubahan history live atau event rekaan.

## Tahap 4 — Antrean Assy dan scan pengurang stok

### 4A. Rilis snapshot ke antrean pada lingkup pilot

**File:** `backend/src/routes/weeklyPlan.ts`, `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/weeklyPlanReleaseSnapshot.ts`, `backend/src/lib/queueAccess.ts`, `backend/src/routes/production.ts`, `backend/src/routes/printing.ts`, `frontend/src/pages/production/ProductionQueuePage.tsx`. **Tes:** `backend/tests/db/stage4ApprovalReleaseHttp.test.ts`, `backend/tests/unit/weeklyPlanReleaseSnapshot.test.ts`, `backend/tests/unit/queueAccess.test.ts`, `backend/tests/unit/stage4HardGate.test.ts`.

**Kontrak:** rilis tetap melalui `POST /api/weekly-plan/:id/release` oleh Admin setelah persist dan approve. `productionDate`, `targetShift`, `taken`, part/line/proses dari snapshot menentukan item antrean. Usulan pilot: rilis hanya rencana khusus Robot G; satu item antrean per unit snapshot; tolak benturan PN/tanggal/shift antar-rencana. Gunakan penanda rilis yang menjaga keunikan cakupan itu lintas transaksi, terpisah dari jumlah Kanban per cakupan. Jika perlu kolom atau tabel aditif, rencanakan dan uji di DB terisolasi terlebih dahulu.

- [ ] **Uji merah rilis:** snapshot `78 pcs` Shift 1 dan `39 pcs` Shift 2 dengan box `39` menghasilkan tepat tiga item: dua S1 dan satu S2. Gunakan tanggal collect dan produksi berbeda untuk menunjukkan antrean mengikuti tanggal produksi. Backlog tidak masuk antrean. Assert rilis tidak mengubah stok, retry `releaseKey` yang sama tidak menambah item/audit, dan dua rencana bersamaan untuk tuple yang sama tidak sama-sama rilis. Uji rollback jika satu insert gagal, konflik dengan item rencana historis, serta rencana campuran ditolak dalam mode pilot yang diusulkan.
- [ ] **Uji merah akses:** operator aktif dengan role, skill PN, tanggal, dan shift cocok dapat melihat dan mengerjakan item. Operator WorkArea tanpa skill PN, shift salah, atau item tanggal depan tidak dapat memprosesnya melalui UI maupun API. Uji waktu Jakarta di batas shift malam dengan helper tanggal produksi yang sama. Tetapkan kebijakan pekerjaan lewat handover dahulu, lalu uji peran yang boleh menyelesaikannya. Regresi Sub Assy, supplier, dan item lama tetap lulus. Gate tertutup tetap memberi `423`.
- [ ] **Perbaikan:** kirim persis unit snapshot, simpan penanda rilis dan catatan History di transaksi yang sama, serta tolak konflik tanpa menimpa antrean. Terapkan tanggal/skill pada pembacaan antrean pilot dan jalur tulis yang menjalankan pencetakan, penyelesaian, atau perubahan status; jangan mengandalkan filter UI. Pertahankan kewenangan Admin/Leader yang disepakati dan lingkup nonpilot. Simulasi Stage 4 hanya di proses tes dengan helper terisolasi.

### 4B. Scan collect Robot G tetap mengurangi stok

**File:** `backend/src/lib/scan.ts`, `backend/src/routes/scan.ts`, `backend/src/lib/queuePrint.ts` sebagai sumber perilaku penambahan stok, serta penanganan respons pemindai yang saat ini mengharapkan item antrean. **Tes:** `backend/tests/db/scanCollect.test.ts`, `backend/tests/db/scanIdempotency.test.ts`, `backend/tests/db/scanPartNumberQueue.test.ts`, `backend/tests/unit/queuePrintFinalize.test.ts`.

**Kontrak usulan:** scan collect Robot G pada lingkup pilot memakai satu transaksi untuk `Collect Pickup`, event scan dan hitungan CollectPlan yang berlaku, tanpa `QueueItem` atau notifikasi perintah produksi. Respons sukses memiliki identitas event yang stabil; `queueItemId` kosong. Replay menggunakan event walaupun tidak lagi ada item antrean. Scan QR PN biasa dengan kunci baru tetap mewakili scan fisik yang berbeda.

- [ ] **Uji merah scan:** stok `100` dikurangi box `39` menjadi `61`; assert satu ledger `-39`, satu event, tidak ada item antrean baru. Retry dan dua request bersamaan dengan kunci yang sama tetap `61`. Scan kedua dengan kunci baru menjadi `22`. Jika stok `22`, scan ketiga ditolak tanpa event sukses, ledger, atau antrean. Uji juga replay melintasi pergantian konfigurasi pilot, jalur QR PN dan payload lama, dan scan di luar Robot G tetap mengikuti alur sekarang.
- [ ] **Uji merah integrasi stok:** berhasil memproses Kanban produksi `39` pcs menambah stok `+39` tepat sekali. Gagal spool dan retry tidak menambah stok dua kali. Persetujuan/rilis rencana saja tidak menambah atau mengurangi stok.
- [ ] **Perbaikan:** pilih mode pilot di server berdasarkan cakupan terverifikasi dan pengaturan yang sama dengan rilis. Pertahankan transaksi dan pemeriksaan stok atomik; pisahkan hanya cabang pembuatan antrean. Kembalikan ulang respons asli dari jejak event sebelum memutuskan alur baru untuk retry. Jangan otomatis menjadikan scan sumber produksi cadangan saat jadwal belum dirilis; kebijakan kasus ini diputuskan sebelum cutover.
- [ ] **Lulus jika:** `npm run test:db` lulus setelah preflight, unit hard-gate/queue/scan/print lulus, angka rencana sama dengan jumlah item per line/tanggal/shift, dan semua invariant stok terbukti. Gate live tetap tertutup.

### Keputusan sebelum menyelesaikan Tahap 4

Konfirmasi cakupan stock-only (seluruh Assy Robot G atau PN/shift tertentu), tindakan jika tidak ada rilis, rilis rencana Robot G khusus atau subset, penanganan tumpang tindih, pekerjaan yang melintasi handover, serta nasib antrean lama. Rekomendasi awal: rencana pilot khusus Robot G, blokir konflik, pertahankan antrean lama sampai direkonsiliasi, dan jangan hidupkan fallback scan pembuat antrean tanpa keputusan eksplisit. Ini asumsi untuk menyiapkan tes, bukan aturan yang sudah disetujui.

## Tahap 5 — UAT dan aktivasi Robot G

**Rujukan runtime:** [UAT terisolasi](2026-12-18-weekly-schedule-uat-runtime.md) dan [simulasi Stage 4 di DB uji](2026-12-18-stage4-test-simulation.md). Gunakan target yang diizinkan guard; jika runtime tidak menerima target, hentikan UAT dan perbaiki isolasi lewat pekerjaan terpisah. Catat bukti di `PROGRESS.md` dan keputusan di `NEXT-STEP.md`.

- [ ] **Siapkan fixture dan matriks hasil:** rencana Robot G memakai tiga dari lima PN, satu hari/shift kosong, satu kasus backlog, serta operator terampil dan tidak terampil. Gunakan golden case `1170 pcs / 4 hari / box 39`: `156 pcs` atau `4 Kanban` per shift per hari, `1248 pcs` atau `32 Kanban` rilis bila kapasitas cukup. Kelebihan `78 pcs` tetap hasil pembulatan; rilis sendiri tidak menambah stok.
- [ ] **Uji ujung-ke-ujung:** buat dan edit draft, baca History, preview, simpan, setujui, rilis, buka Antrean Assy di tanggal/shift benar, proses Kanban, dan scan collect. Cocokkan jumlah per PN/line/tanggal/shift di snapshot, UI, antrean, dan ledger. Ulangi release/scan dengan kunci sama; verifikasi tidak ada pekerjaan atau perubahan stok tambahan. Uji layar sempit, kalender libur/override, role salah, dan antrean nonpilot.
- [ ] **Latih penghentian dan pemulihan di DB uji:** hentikan rilis baru saat ada anomali; inventarisasi pekerjaan menunggu, sudah mulai, tercetak, dan selesai. Buktikan bahwa transaksi stok yang sah tidak dihapus atau dijalankan ulang. Selaraskan sisa pekerjaan sebelum mengembalikan sumber antrean lama. Uji kembali retry yang berasal sebelum/selama perubahan mode.
- [ ] **Tinjau bukti sebelum aktivasi:** catat PN pilot, kalender resmi, aturan lembur Shift 1, akun/skill resmi, tanggal dan shift mulai, petugas, serta keputusan antrean lama. Sajikan status lulus/gagal, bukti rekonsiliasi, risiko, dan cara penghentian. Jika ada syarat belum terpenuhi, statusnya *belum siap* dan gate tetap tertutup.
- [ ] **Aktivasi hanya jika disetujui terpisah:** pada jendela yang disetujui, ubah sumber antrean dan mode scan Robot G bersama. Lakukan verifikasi satu siklus resmi, lalu cocokkan antrean, ledger, History, dan hasil nonpilot. Hentikan rilis bila ada selisih atau duplikasi. Jangan memperluas ke line lain sebelum evaluasi pilot dan kapasitas yang terverifikasi.

## Bukti yang dicatat setiap tahap

Simpan tanggal, lingkup fixture, jumlah tes lulus/gagal, hasil aktual versus ekspektasi, bukti browser bila relevan, dan pekerjaan yang tertunda. Pisahkan lulus implementasi, lulus UAT, serta izin aktivasi. Tahap yang belum dijalankan tetap ditandai tertunda.
