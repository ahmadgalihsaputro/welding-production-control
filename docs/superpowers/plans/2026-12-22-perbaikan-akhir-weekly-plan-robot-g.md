# Perbaikan Akhir Weekly Plan Robot G — Rencana Implementasi

> **Untuk pelaksana:** Gunakan `executing-plans` dan `test-driven-development`. Kerjakan langsung di workspace utama. Langkah memakai checkbox.

**Tujuan:** Tuntaskan alur Buat, Edit, dan Antrean Assy Robot G sesuai hasil audit.

**Pendekatan:** Pakai endpoint, transaksi, dan snapshot yang sudah ada. Perbaiki tampilan hasil rilis, jaga status antrean saat ditulis, dan periksa penugasan WorkArea secara terpisah dari User Skill.

**Teknologi:** React, Express, Prisma/PostgreSQL, dan `node:test`.

**Spesifikasi:** [Alur yang disepakati](2026-12-21-weekly-plan-siap-dan-antrean-operator.md#alur-yang-disepakati).

## Batas Pelaksanaan

- Gunakan workspace utama dan `wpc/public`. Akses database untuk verifikasi bersifat baca-saja. Gunakan mock untuk tes operasi tulis, termasuk simulasi gate aktif.
- Pertahankan Stage 4 mati di layanan nyata. Jangan menulis antrean, mengubah stok/Ledger, atau mencetak Kanban nyata saat verifikasi. Jangan terbitkan draft lama secara massal.
- Jangan buat worktree, database/schema, atau layanan trial. Jangan gunakan port `5173` untuk WPC selama dicadangkan untuk aplikasi lain. Jangan commit atau push.
- Pertahankan perilaku rencana campuran, non-pilot, dan antrean lama di luar pilot. Pakai input dan distribusi Qty Collect yang sudah ada.

## Fokus Review

- Respons Buat hilang setelah transaksi berhasil: retry memakai ID dan payload awal, tanpa duplikasi.
- Gate mati untuk create pilot baru: blokir Buat Rencana dan pertahankan isian. Rencana non-pilot tetap bisa menjadi draft.
- Detail yang baru dirilis belum memiliki state preview: tampilkan alokasi tersimpan, termasuk backlog jika ada.
- Edit bersamaan dengan mulai kerja atau klaim cetak: cegah pengarsipan pekerjaan yang sudah dikunci dan perubahan parsial.
- Operator punya skill tetapi WorkArea berbeda: tolak akses pilot; Shift 2 setelah tengah malam tetap mengacu pada tanggal mulai.

### Task 1: Selesaikan alur Buat dan tampilan hasil terbit

**File:** `frontend/src/lib/weeklyPlanFormState.ts`, `frontend/src/pages/production/WeeklyPlanFormPage.tsx`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`. **Tes:** `frontend/tests/weeklyPlanFormFlow.test.ts`, `frontend/tests/weeklyPlanWorkspace.test.ts`.

- [x] Tambah regresi: `getWeeklyPlanCreateMode(null, true, false)` menghasilkan `blocked`; input non-pilot dengan gate mati tetap `draft`. Pastikan gate mati menampilkan alasan dan tidak mengirim POST draft untuk pilot. Jaga tes retry lama.
- [x] Tambah regresi detail: rencana terbit dengan snapshot dan `result === null` menampilkan status **Siap / Terjadwal** serta alokasi tersimpan per tanggal/shift. Jangan tampilkan **Belum dihitung**, **Hitung (Preview)**, atau aksi rilis untuk rencana itu.
- [x] Jalankan tes fokus dan pastikan regresi gagal sesuai temuan. Perbaiki pemilihan mode Buat dan gunakan tampilan alokasi tersimpan yang sudah ada pada detail rilis. Pisahkan backlog dari jumlah yang teralokasi. Pertahankan isian jika Buat gagal.
- [x] Jalankan dari `frontend`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanFormFlow.test.ts tests/weeklyPlanWorkspace.test.ts`. Harapkan semua lulus.

### Task 2: Lindungi pekerjaan yang pernah dimulai dan selisih antrean

**File:** `backend/src/routes/production.ts`, `backend/src/lib/queueAccess.ts`, `backend/src/lib/weeklyPlanQueueReconciliation.ts`, `backend/src/services/productionPlanning.service.ts`. **Tes:** `backend/tests/unit/queueAccess.test.ts`, `backend/tests/unit/weeklyPlanQueueReconciliation.test.ts`, `backend/tests/unit/weeklyPlanScheduledEditTransaction.test.ts`.

- [x] Tambah regresi: Admin/Leader tidak bisa mengembalikan item Weekly Plan Robot G `running` atau `complete` ke `waiting`; alur non-pilot tetap sama. Uji saat status berubah setelah pembacaan awal.
- [x] Pastikan tes edit mencakup pengurangan/penambahan pada shift aktif dan mendatang, shift lewat, serta status `printing`, `unknown`, `printed`, dan jumlah cetak positif. Konflik harus menolak seluruh revisi tanpa perubahan rencana, History, atau antrean.
- [x] Tonton tes baru gagal. Lindungi transisi status di sisi server dan pada operasi tulis, termasuk saat ada operasi bersamaan. Pertahankan penguncian dalam transaksi edit serta aturan cocokkan item terkunci lebih dahulu. Jangan menebak riwayat pekerjaan dari data lama yang tidak punya bukti.
- [x] Jalankan dari `backend`: `npx --no-install tsx --test tests/unit/queueAccess.test.ts tests/unit/weeklyPlanQueueReconciliation.test.ts tests/unit/weeklyPlanScheduledEditTransaction.test.ts`. Harapkan semua lulus.

### Task 3: Terapkan WorkArea, User Skill, dan shift akun pada antrean pilot

**File:** `backend/src/middleware/auth.ts`, `backend/src/lib/queueAccess.ts`, `backend/src/routes/production.ts`, dan pemanggil otorisasi antrean pilot di `backend/src/routes/printing.ts`. **Tes:** `backend/tests/unit/queueAccess.test.ts`, `frontend/tests/queueScheduleRefresh.test.ts`, `frontend/tests/queueRealtime.test.ts`.

- [x] Tambah regresi akses operator: skill benar dengan WorkArea yang tidak cocok line/tipe/proses ditolak; WorkArea benar tanpa skill PN ditolak; shift akun salah ditolak. Semua syarat cocok pada slot aktif mengizinkan akses. Admin tetap bisa melihat jadwal seluruh periode.
- [x] Tonton tes baru gagal. Untuk antrean pilot, pakai penugasan WorkArea tersimpan dan skill PN sebagai dua syarat terpisah. Gunakan aturan yang sama saat menampilkan antrean dan saat mengotorisasi kerja atau cetak. Pertahankan aturan antrean lama di luar pilot.
- [x] Uji kembali batas `20:30 WIB`, tengah malam, dan `07:30 WIB`. Pastikan respons lama tidak mengembalikan item shift sebelumnya pada layar operator.
- [x] Jalankan dari `backend`: `npx --no-install tsx --test tests/unit/queueAccess.test.ts`. Jalankan dari `frontend`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/queueScheduleRefresh.test.ts tests/queueRealtime.test.ts`. Harapkan semua lulus.

### Task 4: Verifikasi alur lengkap

- [x] Jalankan `npm test`, `npm run typecheck`, dan `npm run build` pada `backend` dan `frontend`, lalu `git diff --check` di root. Harapkan nol tes gagal, perintah build dan typecheck sukses, serta tidak ada error whitespace.
- [x] Dengan mock, uji Buat satu klik, retry, Edit dengan preview terbaru, simpan revisi, konflik tanpa tulis parsial, serta tampilan Admin dan operator. Uji GET daftar/detail secara baca-saja jika layanan dan sesi sah sudah tersedia.
- [x] Laporkan hasil untuk setiap poin spesifikasi. Bedakan bukti kode/tes, verifikasi baca-saja, dan UAT operasional yang belum dijalankan.

**Hasil verifikasi:** Backend 434/434 tes; frontend 391/391; typecheck dan build kedua aplikasi lulus; `git diff --check` lulus dengan peringatan line-ending Git. Tes rollback mencetak `simulated second-day failure` sebagai kegagalan simulasi yang diharapkan.

**Fix pass review akhir:** CAS status antrean kini menolak item yang sudah diarsipkan. Retry create memulihkan ringkasan lengkap, termasuk hari overload yang tidak dirilis, dalam urutan tanggal lalu line ID, dan tetap replay saat gate mati. Create baru tetap diblokir tanpa transaksi. Form mempertahankan retry saat status gate mati/tidak diketahui dan hanya membuang request untuk penolakan pasti. Shift view mengecualikan tanggal historis nonaktif.

Tidak ada UAT API/UI terautentikasi; tidak ada jadwal yang dibuat selama perbaikan. Tidak ada commit atau push.

**Override operasional (2026-12-22):** Atas instruksi eksplisit pengguna, `STAGE4_OPERATIONS_ENABLED=true` ditambahkan ke `backend/.env`, lalu backend aktif di port `4000` direstart. Override ini menggantikan batas Stage 4 mati pada rencana ini. Tombol kini dapat menulis jadwal dan item antrean nyata setelah Admin mengirim form.
