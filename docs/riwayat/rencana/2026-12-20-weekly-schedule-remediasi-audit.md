# Weekly Schedule — Rencana Implementasi Remediasi Audit

> **Untuk pelaksana:** Setelah rencana ini disetujui untuk dieksekusi, gunakan `executing-plans` dan kerjakan berurutan. Langkah memakai checkbox. Akhiri setiap bidang kerja dengan bukti tes, bukan commit.

**Status:** Task 0–8 selesai untuk cakupan uji terisolasi. Lihat [serah terima laptop kantor](../../../NEXT-STEP.md) untuk hasil per task dan langkah berikutnya. Migrasi live dan aktivasi pilot masih menunggu persetujuan tertulis terpisah.

**Goal:** Tutup gap audit Weekly Schedule dari preview yang ditinjau Admin sampai antrean, History, scan, cetak, ledger, dan UI responsif.

**Architecture:** Ikat konfirmasi Admin pada preview dan gunakan satu transaksi rilis dengan klaim slot yang unik untuk Robot G. Simpan perubahan revisi dan durasi produksi baru secara aditif; terus baca data lama tanpa menebak nilai yang hilang. Uji seluruh alur dengan aplikasi nyata di loopback dan printer stub.

**Tech Stack:** TypeScript, React, Express, Prisma/PostgreSQL, `node:test`, Chromium.

**Spec:** [Aturan Qty Collect dan antrean 20 Desember](2026-12-20-weekly-schedule-qty-collect-dan-antrean-assy.md), [pilot Robot G](../spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md), dan [Tahap 2B, 3, 4, 5](2026-12-19-weekly-schedule-robot-g-pilot-tahap-1-5.md). Status tahap pada dokumen lama tidak menggantikan bukti di checklist ini.

## Batas dan pilihan desain

- Pertahankan Qty Collect per PN/tanggal, box utuh minimum, bobot 8:7, backlog pada tanggal asal, lembur S1 maksimum 200 menit, dan gate live tertutup. Draft multi-line tetap boleh dibuat; rilis atomik pilot hanya untuk rencana Assy Robot G.
- Gunakan identitas preview dari server dan tolak konfirmasi jika perubahan membuat preview usang. Membiarkan hitung ulang tanpa pembanding merilis angka yang belum ditinjau. Menyimpan setiap preview sebagai baris DB menambah retensi dan mengubah kontrak preview baca-saja.
- Gunakan tabel klaim slot, satu baris per PN/tanggal produksi/shift pilot. Satu slot tetap dapat memuat beberapa Kanban. Memeriksa duplikasi di UI atau menaruh indeks unik tuple langsung pada `QueueItem` tidak memenuhi kontrak ini.
- Pertahankan tampilan desktop dua kartu. Rapikan tab, kepadatan, dan akses data pada viewport sempit dengan komponen yang ada. Desain ulang global dan kapasitas operasional multi-line berada di luar cakupan.
- Selama remediasi, pertahankan perubahan lokal tanpa commit, push, merge, atau rebase. Commit dan push kemudian diizinkan untuk serah terima kode kantor. Semua write tes hanya untuk fixture di DB loopback `wpc_test_*` yang sudah lolos preflight. Jangan ubah Master Data/stok live, migrasi/gate live, atau cetak ke printer fisik.

## Urutan dan peta file

| Bidang | Milestone | Titik perubahan utama |
|---|---|---|
| 0 — Baseline | Identitas DB dan artefak audit jelas | `backend/tests/helpers/`, `backend/prisma/migrations/`, `PROGRESS.md`, `NEXT-STEP.md` |
| 1 — Integritas jadwal | Preview terikat; semua writer pilot memakai aturan yang sama | `backend/src/services/productionPlanning.service.ts`, `backend/src/routes/weeklyPlan.ts`, `backend/prisma/schema.prisma`, `frontend/src/lib/weeklyPlanApi.ts`, `WeeklyPlanDetailPage.tsx` |
| 2 — Jejak dan akses | History, bukti alokasi, daftar operator | `backend/src/lib/weeklyPlanReleaseSnapshot.ts`, `backend/src/lib/weeklyPlanHistory.ts` (baru), route Weekly Plan, `frontend/src/lib/savedPlanView.ts`, `partShiftView.ts`, kartu dan detail |
| 3 — Web dan operasional | UI responsif, scan, printer, UAT | `frontend/src/components/ui/Tabs.tsx`, halaman Weekly Plan, stylesheet; `backend/src/lib/scan.ts`, `backend/src/uat/`, fixture HTTP/Chromium |

Jalankan 0 → 1 → 2 → 3. Task 5 dan 6 dapat dikerjakan terpisah setelah Task 0; UAT terakhir menunggu semua task wajib.

## Gate verifikasi bersama

- **Unit fokus backend:** dari `backend/`, `node --import=tsx --test tests/unit/<file>.test.ts`.
- **HTTP/DB fokus:** dari `backend/`, tetapkan `WPC_TEST_DB=1` dan `WPC_TEST_DATABASE_URL` dari sumber lokal yang disetujui. Jalankan `npm run test:db:preflight`, lalu `node --import=tsx --import=./tests/helpers/bootstrap.ts --test --test-concurrency=1 tests/db/<file>.test.ts`. Lulus jika identitas target cocok dan tidak ada failure/skip pada skenario baru.
- **Frontend fokus:** dari `frontend/`, `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/<file>.test.ts`. Tes browser harus memakai UI yang dirender, bukan hanya pencarian teks source.
- **Setiap task:** catat kegagalan awal yang benar, hasil setelah perbaikan, file yang berubah, dan batas yang tersisa. Test fixture harus membersihkan datanya sendiri. Jangan jalankan dua suite yang mengubah fixture ShiftConfig/kalender pada DB yang sama secara bersamaan.
- **Migrasi aditif:** verifikasi target lewat preflight sebelum migrasi DB uji. Pastikan datasource migrasi memakai URL uji yang sama, tanpa fallback `.env`. Terapkan migrasi di target kosong dan salinan uji dengan baris historis. Bandingkan data lama, uji reader lama terhadap skema yang sudah diperluas, lalu uji reader baru membaca data lama. Rollback aplikasi hanya saat gate tertutup dan tidak ada writer pilot versi lama yang dapat berjalan; biarkan kolom/tabel aditif dan data tetap ada. Tidak ada drop/backfill data live di rencana ini.

## Review Focus

- Rilis sukses lalu respons hilang; retry masih harus berhasil walau master berubah setelahnya (Task 1).
- Dua rencana part sama dengan beberapa Kanban per slot; kegagalan slot kedua harus me-rollback slot pertama, antrean, audit, dan rencana (Task 2).
- Revisi historis tanpa event, pembaruan tanpa perubahan Qty Collect, dan event gagal ditulis (Task 3).
- Pembulatan dan backlog muncul pada tanggal yang sama; UI menampilkan angka terpisah dengan jam historis yang tidak diketahui (Task 4).
- Shift 2 melintasi tengah malam; stok hanya cukup untuk satu scan ketika dua request dengan key sama masuk bersamaan (Task 7–8).

## Task 0 — Bekukan baseline audit dan fixture

**Baca:** `PROGRESS.md`, `NEXT-STEP.md`, rencana acuan; `backend/tests/helpers/bootstrap.ts`, `testDbGuard.ts`, `testServer.ts`, `planningFixtures.ts`; `docs/qa/stage4-phase1-2/mockApi.mjs`.

- [ ] Identifikasi diff yang sudah ada dengan `git status --short --branch` dan `git diff --check`. Catat baseline tanpa menimpa pekerjaan lokal. Angka terakhir pembanding: backend 371, frontend 350, DB 285; hasil dari eksekusi baru harus dicatat terpisah.
- [ ] Preflight `wpc_test_local_20261218:5433` bila masih menjadi target yang disetujui. Jika berbeda, pastikan identitas aktual cocok dengan URL eksplisit dan policy guard. Catat hanya nama/host/port/schema; jangan cetak URL atau kredensial.
- [ ] Siapkan fixture acuan di tes yang ada: `75110C000P`, 21–24 Desember 2026, Qty Collect `[75,75,50,50]`, packaging `25`, Cycle Time `60` detik, dua shift aktif dan kapasitas cukup. Hasil `[[50,25],[50,25],[25,25],[25,25]]`, 10 Kanban × 25 pcs, 250 pcs, backlog 0. Sertakan fixture libur/override, tanggal nol, overload, packaging berbeda, dan item lama.
- [ ] Catat ulang gap yang masih muncul sebelum menyentuh source. Jika working tree sudah memperbaiki satu gap, verifikasi kontraknya dan lewati perubahan yang duplikat.

## Task 1 — Ikat konfirmasi ke preview yang ditinjau

**Ubah:** `backend/src/services/productionPlanning.service.ts`, `backend/src/routes/weeklyPlan.ts`, `backend/prisma/schema.prisma` dan migrasi aditif, `frontend/src/types/index.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`. **Tes:** `backend/tests/db/stage4ApprovalReleaseHttp.test.ts`, `frontend/tests/weeklyPlanStage4ApprovalRelease.test.ts`.

**Kontrak:** Preview menambah `previewFingerprint: string` untuk draft pilot. `POST /:id/schedule` meminta `expectedRevision`, `previewFingerprint`, `releaseKey`, `releaseReason`, dan `approvalReason` bila overload. Revision usang tetap `409 WEEKLY_PLAN_REVISION_CONFLICT`; preview usang mengembalikan `409 WEEKLY_PLAN_PREVIEW_STALE`. Gate tertutup tetap `423`.

- [ ] Tambah tes merah: preview 250 pcs, ubah packaging fixture ke 30 tanpa mengubah revisi, lalu konfirmasi preview lama. Assert `409`, jumlah antrean dan audit tidak berubah, serta seluruh hari tetap tidak terbit. Ulangi untuk Cycle Time, kapasitas shift, kalender, dan routing part. Input unrelated di luar lingkup preview tidak membatalkan jadwal.
- [ ] Bentuk fingerprint versi server dari payload kanonik: ID/revisi rencana, Qty Collect per PN/tanggal, routing, packaging/Cycle Time efektif, kapasitas dan kalender yang dipakai, serta unit teralokasi dan backlog. Urutkan data secara stabil. Jangan sertakan waktu request atau urutan hasil query yang tidak bermakna.
- [ ] Hitung konfirmasi, bandingkan fingerprint, dan buat snapshot dari **hasil hitung yang sama**. Baca plan, master, shift, dan kalender dari satu snapshot transaksi; teruskan client transaksi ke reader yang relevan. Jangan panggil kalkulator dari client Prisma global di tengah transaksi. Perubahan yang sudah commit sebelum snapshot konfirmasi harus terlihat; transaksi konkurensi yang tidak dapat diserialkan selesai sebagai konflik tanpa write parsial.
- [ ] Simpan `scheduleRequestFingerprint` nullable pada rencana saat konfirmasi sukses. Nilainya mencakup `expectedRevision`, `previewFingerprint`, key, dan alasan yang sudah dinormalisasi. Replay key dan fingerprint request yang sama membaca kembali ringkasan rilis dari snapshot tersimpan sebelum cek readiness baru; `createdQueueItems: 0` pada replay. Key sama dengan payload konfirmasi berbeda mendapat `409 WEEKLY_PLAN_SCHEDULE_REPLAY_CONFLICT`. Replay historis tanpa fingerprint tetap mengikuti kontrak endpoint lama.
- [ ] Di frontend, blok aksi saat belum ada fingerprint atau preview usang. Saat `WEEKLY_PLAN_PREVIEW_STALE`, pertahankan hasil lama sebagai referensi dengan pesan `Data produksi berubah. Hitung ulang sebelum menjadwalkan.` Preview baru harus ditinjau dan dikonfirmasi lagi. Tambah regresi preview gagal tidak menghapus tampilan sebelumnya.
- [ ] Jalankan suite HTTP/DB dan frontend fokus. Buktikan preview tidak menulis draft/hari/antrean, hasil konfirmasi cocok dengan preview, serta retry sukses tidak menulis ulang meski kondisi master berubah.

## Task 2 — Tutup jalur rilis ganda dan lacak asal antrean

**Ubah:** `backend/src/services/productionPlanning.service.ts`, `backend/src/routes/weeklyPlan.ts`, `backend/src/lib/weeklyPlanReleaseSnapshot.ts`, `backend/prisma/schema.prisma` dan migrasi aditif. **Tes:** `backend/tests/db/stage4ApprovalReleaseHttp.test.ts`, `backend/tests/unit/stage4HardGate.test.ts`.

**Kontrak DB:** Tambah `WeeklyPlanReleaseSlot` dengan unique `(partNumber, productionDate, targetShift)` untuk Assy Robot G, serta `planDayId` yang menunjuk hari snapshot. `QueueItem.weeklyPlanReleaseSlotId` nullable bagi item lama/nonpilot. Satu slot boleh punya banyak `QueueItem`; satu slot tetap tercatat meski item selesai atau diarsip.

- [ ] Tes merah: overlap dari dua WPP pada PN/tanggal/shift yang sama harus hanya menghasilkan satu pemenang, termasuk saat dua request berbeda masuk bersamaan. PN/tanggal/shift berbeda dapat terbit. Fixture 10 Kanban tetap membuat 10 item; konflik pada tanggal kedua me-rollback item dan klaim tanggal pertama.
- [ ] Masukkan klaim di service rilis bersama sebelum pembuatan antrean pilot. Cocokkan dengan item jadwal historis bertanggal; konflik historis yang tanggal/shiftnya tidak terbukti masuk daftar rekonsiliasi, tanpa backfill tebakan. Ubah konflik unique slot menjadi `409 WEEKLY_PLAN_SCHEDULE_CONFLICT`; jangan konversi konflik DB di luar constraint slot ke kode tersebut.
- [ ] Jadikan `/schedule` satu-satunya pintu yang boleh **membuat** rilis Robot G baru. `/release` lama mempertahankan perilaku rencana nonpilot dan replay rilis historis yang sudah tercatat. Untuk rencana Robot G belum rilis, balas `409 WEEKLY_PLAN_USE_SCHEDULE` dengan pesan yang menuntun Admin. Rencana approved lama yang belum terbit masuk rekonsiliasi; jangan otomatis dikembalikan ke draft. Draft campuran tetap bisa preview; rilis pilot baru dari rencana campuran ditolak.
- [ ] Uji API saat gate tertutup, non-Admin, `schedule` vs `release`, rencana campuran/nonpilot, dan retry key historis. Assert jumlah event/audit, klaim, dan antrean; rilis sendiri tidak menulis stok atau ledger.
- [ ] Buktikan migrasi aditif dengan baris historis tanpa FK, release key lama, rilis baru dengan FK, dan checksum/skema DB uji. Jangan membuat klaim baru atas item lama yang ambigu.

## Task 3 — Buat History per revisi yang bisa ditelusuri

**Buat:** `backend/src/lib/weeklyPlanHistory.ts`, tes `backend/tests/db/weeklyPlanHistory.test.ts`, migrasi aditif. **Ubah:** `backend/prisma/schema.prisma`, `backend/src/routes/weeklyPlan.ts`, `backend/src/services/productionPlanning.service.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`.

**Kontrak:** `WeeklyPlanHistoryEvent(planId, revision, action, occurredAt, actorId, actorName, changes)` unik per `(planId, revision)`. `GET /api/weekly-plan/:id/history?page=1&take=20` khusus Admin, hasil `{ items, page, take, total }`, revisi terbaru dahulu. `changes` memuat `before`/`after` hanya untuk nilai yang berubah; hilang/ditambah memakai `null`, bukan `0`.

- [ ] Tes merah: draft rev 1; edit Qty Collect satu tanggal `100→72` dan catatan; rev 2 menyimpan pelaku, waktu, nilai sebelum/sesudah tanpa tanggal yang tidak berubah. Uji tambah/hapus PN, perubahan periode, paging, dua PATCH revisi sama, dan akun non-Admin mendapat `403`.
- [ ] Tulis event untuk `create`, `edit`, `persist`, `overwrite`, `approve`, `release`, `cancel` pada transaksi mutasi pemilik revisi. Untuk `/schedule`, catat tahap yang menaikkan revisi; setiap event commit atau rollback bersama transaksi luar. Ringkasan operasi berisi jumlah unit/hari, alasan, atau batch sesuai aksi; jangan menduplikasi seluruh snapshot. Pertahankan AuditLog umum.
- [ ] Paksa kegagalan insert event pada DB uji. Assert rencana, antrean, dan audit rollback. Preview, mutasi gagal, dan replay sukses tidak menambah event. Rencana lama tanpa event mempertahankan metadata yang sudah ada; jangan backfill diff tanpa bukti.
- [ ] Muat History saat tab dibuka. Admin melihat loading, empty, error/retry, paging, pelaku/waktu, aksi, dan diff Qty Collect. Pengguna lain melihat metadata lama yang memang boleh dilihat, tanpa request ke endpoint Admin.
- [ ] Jalankan tes HTTP/DB dan browser untuk History baru serta rencana lama. Verifikasi timezone tampilan waktu dan kesesuaian revisi DB/API/UI.

## Task 4 — Jelaskan pembulatan dan pertahankan jam pada snapshot

**Ubah:** `backend/src/lib/productionPlanningCore.ts`, `backend/src/lib/weeklyPlanReleaseSnapshot.ts`, `backend/src/routes/weeklyPlan.ts`, `frontend/src/lib/savedPlanView.ts`, `frontend/src/lib/partShiftView.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, `WeeklyPlanShiftCards.tsx`. **Tes:** `backend/tests/unit/{productionPlanningCore,weeklyPlanReleaseSnapshot}.test.ts`, `frontend/tests/{partShiftView,weeklyPlanStage4Phase5}.test.ts`.

**Kontrak per PN/tanggal:** `roundingPcs = roundedTargetPcs - customerCollectQty` hanya bila target box dapat ditentukan; gunakan `null` saat tidak dapat dibuktikan. `backlogPcs` tetap unit yang belum teralokasi. Tampilkan `Selisih pembulatan` secara terpisah; jangan menyebutnya stok masuk. Snapshot baru menyimpan `durationSeconds` per unit dan selisih pembulatan. Reader tetap menerima snapshot lama.

- [ ] Tes merah: Qty Collect `114`, box `10`, cap cukup: target **120**, selisih **+6**, alokasi **120**, backlog **0**. Pada fixture cap yang hanya muat **110**, assert target **120**, selisih **+6**, backlog **10** pada tanggal itu. Fixture 250 pcs menghasilkan selisih **0**, tanpa kartu selisih yang kosong.
- [ ] Buat snapshot versi baru dari unit hasil hitung yang sama. Simpan durasi dalam detik dengan presisi kalkulasi; jumlahkan per PN/shift/line untuk tampilan. Buktikan perubahan Cycle Time setelah rilis tidak mengubah jam historis, dan rerender/reload memakai snapshot yang sama. Untuk v1 tanpa bukti durasi, tampilkan `—`.
- [ ] Hubungkan angka backend ke ringkasan dan rincian tanggal. Saat buka ulang rencana yang sudah terbit, tampilkan ringkasan dan backlog tersimpan yang dapat dibuktikan. Jangan menampilkan `Belum dihitung` pada rencana yang punya snapshot. Bedakan tanggal/shift kosong yang terbukti dari rincian historis yang tidak tersedia.
- [ ] Jalankan unit fokus dan DB round-trip. Assert satuan `pcs`, `Kanban`, dan `jam` konsisten; menit agregat tidak dihitung ulang per PN atau tertimpa oleh nilai master terkini.

## Task 5 — Tampilkan User Skill yang berlaku untuk PN pilot

**Ubah:** `backend/src/routes/weeklyPlan.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanShiftCards.tsx`, `WeeklyPlanDetailPage.tsx`. **Tes:** `backend/tests/db/weeklyPlan.test.ts`, `frontend/tests/weeklyPlanWorkspace.test.ts`.

**Kontrak:** `GET /api/weekly-plan/:id/eligible-operators`, khusus Admin, mengembalikan `{ items: [{ partNumber, operators: [{ id, name }] }] }` untuk PN Assy Robot G yang ada di rencana. Daftar menyatakan *berkualifikasi*, tanpa klaim sedang bertugas.

- [ ] Tes merah: tampilkan operator Assy aktif dengan skill PN tepat, termasuk yang sedang di shift lain. Keluarkan akun nonaktif, skill PN lain, role salah, dan WorkArea tanpa skill. PN tanpa skill mendapat `[]`. PN luar rencana dan atribut identitas tambahan tidak boleh muncul. Non-Admin mendapat `403`.
- [ ] Query terlingkup melalui `UserPartSkill` dan status akun. FE buka rincian dari baris PN, muat data satu kali per rencana ketika rincian dibuka, dan beri state error/retry tanpa mengubah angka alokasi. Empty copy: `Belum ada User Skill untuk PN ini`.
- [ ] Cross-check dengan guard antrean, label, dan spool: WorkArea saja tidak cukup; operator masih harus lolos scope area dan shift yang benar. Daftar skill tidak menghitung kapasitas atau menyediakan jadwal personel. Jangan menulis skill live.
- [ ] Jalankan tes fokus dan cek browser Admin/Leader. Buktikan dengan akun dummy terampil, tanpa skill, dan beda shift. Daftar kosong memberi informasi untuk cutover; jangan menjadikannya blocker kalkulasi baru tanpa keputusan pemilik.

## Task 6 — Rapikan list, form, tab, dan kartu shift

**Ubah:** `frontend/src/components/ui/Tabs.tsx` dan pemanggil terkait, `frontend/src/pages/production/WeeklyPlan{ListPage,FormPage,DetailPage,ShiftCards}.tsx`, `frontend/src/styles/{pages,components}.css`. **Tes:** `frontend/tests/{weeklyPlanWorkspace,weeklyPlanFormDialog,weeklyPlanFormFlow}.test.ts`, uji browser fixture dari `docs/qa/`.

- [ ] **Tab:** tulis regresi perilaku: satu tab utama dalam urutan `Tab`; panah kiri/kanan dan Home/End memindahkan fokus; panel aktif berlabel; fokus tidak hilang ketika tab kondisional hilang. Pakai pola tab tanggal yang sudah bekerja. Jika panel butuh fetch, aktifkan dengan Enter/Spasi; tab tanggal lokal tetap mengikuti fokus. Tab aktif selalu terlihat pada baris scroll, punya indikator selain warna, dan pilihan tanggal S1/S2 tetap independen.
- [ ] **Detail:** pertahankan gap antarkartu **12–16 px** dan padding kartu shift **20 px desktop / 16 px mobile** sebagai acuan. Kurangi tiga kartu statistik bertumpuk di HP menjadi ringkasan kompak. Hindari kartu shift kosong setinggi kartu penuh. Singkatkan label tanggal, misalnya `Sen 21/12`, dengan nama aksesibel lengkap; lima tanggal pada tiap kartu terlihat tanpa scroll di desktop 1440 px.
- [ ] **Tablet/HP:** kartu dua kolom hanya jika lebar konten cukup untuk empat kolom tabel shift; jika tidak, tumpuk. Jaga konteks PN saat scroll; pada 320–375 px, nilai PCS, Kanban, dan jam tetap dapat dibaca dengan layout ringkas atau scroll internal berlabel. Jangan membuat halaman scroll horizontal. Pertahankan Qty Collect sebagai tabel per tanggal dengan PN lengket dan scroll internal yang bisa difokuskan.
- [ ] **Daftar:** pada 375 px tampilkan nomor WPP, status, dan akses aksi utama tanpa scroll ke ujung kanan. Pertahankan kolom lengkap di desktop. Cek cari, pagination, role, aksi edit draft, batal dengan konfirmasi, dan akses History.
- [ ] **Picker:** karena field yang tersedia `process`, ubah `Deskripsi` menjadi `Proses` dan pencarian menjadi `Cari PN atau proses`. Buat filter menyesuaikan lebar dialog agar `Semua Production Line` terbaca; pertahankan aksi tambah/pagination dapat dijangkau. Uji fixture 53 kandidat (`50 + 3`), seleksi lintas halaman, hasil kosong, dan fokus kembali ke tombol pembuka saat dialog ditutup.
- [ ] Jalankan browser pada **1440, 1280, 1024, 900, 768, 375, 320 px**, termasuk mode terang/gelap, keyboard tanpa mouse, dan skala teks 200%. Ulangi detail dengan 5/6 tanggal, tanggal kosong, topbar Robot H saat rencana Robot G, dan fixture 33 line/330 PN. Pastikan hasil pencarian tidak mengubah subtotal line. Periksa sticky topbar tidak menutupi fokus. Simpan screenshot list, form/picker, dan detail shift pada desktop/tablet/HP. Catat `scrollWidth/clientWidth`, padding/gap, posisi tab, dan hasil kontrol; fixture mock hanya membuktikan UI.

## Task 7 — Tutup risiko retry scan dan siapkan pemulihan stok

**Ubah:** `backend/src/lib/scan.ts`, `backend/src/lib/scanProcess.ts`, bila dibutuhkan `backend/src/routes/scan.ts`; `backend/src/lib/ledgerReversal.ts` untuk klasifikasi pesan rekonsiliasi. **Tes:** `backend/tests/db/{scanCollect,scanIdempotency,scanPartNumberQueue}.test.ts`, `backend/tests/unit/ledgerReversal.test.ts`.

- [ ] Tes merah: dua request stok cukup untuk tepat **1 box** masuk bersamaan dengan key sama. Keduanya memperoleh identitas scan yang sama; saldo menjadi **0**, satu ledger/event/kenaikan CollectPlan, dan nol antrean. Retry harus membaca event lagi setelah memperoleh lock dan sebelum gerak stok; kegagalan stok pada scan baru tetap ditolak. Uji key baru mengambil box berikutnya jika stok cukup.
- [ ] Uji payload Kanban lama, QR PN biasa, replay melintasi pergantian mode pilot, sumber scan nonpilot, dan scan tanpa jadwal terbit. Pertahankan semantik scan nonpilot. Tidak ada fallback otomatis yang membuat antrean Robot G saat mode stock-only aktif.
- [ ] Bedakan transaksi stock-only yang dapat ditelusuri ke `KanbanScanEvent` dari jejak lama yang hilang. Cocokkan `SCAN:<kanbanId>`, PN, kuantitas, dan satu event; jika tidak cocok atau ambigu, arahkan ke rekonsiliasi manual. Jangan menebak kaitan dari PN saja.
- [ ] Latih prosedur rekonsiliasi manual di DB uji: verifikasi pickup fisik, jejak event/ledger, dan siapa yang mengotorisasi koreksi. Jika keputusan owner adalah reversal otomatis, pecah menjadi task persetujuan tersendiri: definisikan dampak pada hitungan CollectPlan, simpan ledger lawan satu kali, dan uji duplikasi serta audit. Sebelum keputusan itu, jangan melonggarkan aturan reversal.
- [ ] Jalankan tes DB serial dan verifikasi stok, ledger, hitungan, serta jejak audit sebelum/sesudah. Catat prosedur untuk antrean lama, pekerjaan lewat shift, dan hasil cetak yang belum pasti sebagai keputusan, bukan fallback tersembunyi.

## Task 8 — UAT terisolasi: draft sampai ledger dan pemulihan cetak

**Baca/ubah sesuai kebutuhan tes:** `backend/src/uat/{bootstrap,server,testDatabaseTarget}.ts`, `backend/tests/helpers/{bootstrap,testServer}.ts`, `backend/src/routes/printing.ts`, `backend/src/lib/{printSpool,queuePrint,printRecovery}.ts`, `frontend/vite.config.ts`. **Buat:** tes HTTP `backend/tests/db/weeklyPlanSpoolHttp.test.ts` dan driver browser fixture di `docs/qa/`.

- [ ] Sediakan satu runtime loopback: verifikasi identitas Prisma aplikasi sebelum listener, gunakan `wpc_test_*` yang disetujui eksplisit dan lolos guard, proxy frontend hanya ke backend uji. Perbedaan target UAT `wpc_test_20261212:5432` dan DB regresi `wpc_test_local_20261218:5433` harus diselesaikan lewat konfigurasi uji yang dijaga; jangan melonggarkan guard untuk semua DB. Mode operasional hanya aktif di proses uji yang sudah terverifikasi. Browser diuji pada build/config uji; sumber gate produksi tetap tertutup.
- [ ] Stub hanya batas pengiriman ke printer. Pakai route, auth, job DB, ledger, dan recovery asli. Stub menerima job, gagal, atau mengembalikan hasil tidak pasti sesuai skenario; tidak memiliki fallback ke spooler sistem. Jalankan dengan waktu server deterministik yang bisa melewati batas Jakarta **07.29.59 → 07.30** dan **20.29.59 → 20.30**, termasuk Shift 2 lewat tengah malam.
- [ ] **HTTP cetak:** sukses menambah satu Store In sesuai qty snapshot; replay request ID sama tidak memanggil stub atau menulis stok kedua. Spool gagal/unknown tidak menambah stok dan menahan retry. `mark-failed` dengan alasan memulihkan antrian jika cetak fisik tidak terjadi; `confirm-printed` merekam Store In sekali bila cetak memang terjadi. Pisahkan dua skenario fixture supaya tidak mencampur hasil recovery; dua recovery simultan tetap satu perubahan.
- [ ] **Browser penuh:** Admin buat/edit draft → buka History → preview → konfirmasi → buka Antrean Assy. Cocokkan sepuluh unit 25 pcs dan distribusi tanggal/shift fixture Task 0. Skenario terpisah memeriksa backlog, kalender override/libur, operator tanpa skill, dan data historis. Admin/Leader melihat `Terjadwal`; sebelum waktunya, API label, spool, dan mutasi status menolak tanpa efek. Operator yang berhak mencetak satu unit lewat stub, lalu scan collect sekali dan uji replay.
- [ ] **Rekonsiliasi:** cocokkan UI, `allocationSnapshot`, klaim slot, `QueueItem`, History, scan event, print job, dan ledger. Pada skenario satu cetak 25 pcs dan satu pickup 25 pcs, ada **satu +25** dan **satu −25** dengan referensi berbeda; rilis menghasilkan **nol** mutasi stok. Uji nonpilot Sub Assy/supplier tetap berjalan seperti sebelum perubahan.
- [ ] **Gate akhir:** jalankan ulang `npm test`, `npm run typecheck`, dan `npm run build` dari backend dan frontend, `npm run test:db` setelah preflight, serta `git diff --check`. Catat hasil, ukuran layar, role, fixture, dan artefak UAT di `PROGRESS.md`; catat keputusan dan batas tersisa di `NEXT-STEP.md`. Kegagalan, test skip relevan, atau fixture mock-only tidak menghitung sebagai UAT lulus.

## Keputusan pemilik sebelum aktivasi

| Keputusan | Usulan awal untuk diuji, belum dianggap disetujui |
|---|---|
| Antrean lama dan rencana approved yang belum terbit | Inventarisir `waiting/running/printed/complete`; tahan konflik tanpa menghapus atau mengganti otomatis. Rekonsiliasi manual sebelum memindahkan sumber antrean. |
| Pekerjaan melewati shift | Pertahankan penolakan, tandai lewat jadwal, dan tetapkan siapa berwenang memindahkan pekerjaan. Jangan membuka bypass Admin umum. |
| Scan ketika jadwal belum ada | Pertahankan Store Out sesuai pickup fisik selama mode pilot, tanpa membuat perintah produksi cadangan. Pemilik harus menetapkan siapa yang menangani kekosongan jadwal. |
| Koreksi scan tanpa `QueueItem` | Gunakan rekonsiliasi manual terotorisasi sampai aturan reversal dan hitungan CollectPlan disetujui. |
| Pilot, kalender, dan User Skill | Tetapkan PN/cakupan Robot G, kalender resmi, akun/skill tiap PN, penanggung jawab, serta jam mulai. Fixture tidak menjadi sumber data live. |
| Penghentian dan pemulihan | Hentikan rilis baru saat anomali, cocokkan pekerjaan dan stok, lalu putuskan sumber antrean. Jangan hidupkan kembali scan pembuat antrean saat jadwal lama masih terbuka. |

**Definisi selesai:** seluruh task wajib lulus di lingkungan terisolasi. Aktivasi dan migrasi live menunggu keputusan tertulis terpisah. Fixture 33 line/330 PN tidak menetapkan kapasitas atau persetujuan operasional multi-line.
