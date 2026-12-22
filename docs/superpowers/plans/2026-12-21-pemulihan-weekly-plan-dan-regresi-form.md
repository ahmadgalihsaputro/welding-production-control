# Instruksi Pemulihan Weekly Plan dan Perbaikan Form

> **Untuk pelaksana:** Gunakan `executing-plans` dan `test-driven-development`. Jalankan tes regresi sebelum dan sesudah perbaikan. Centang langkah setelah ada bukti.

**Tujuan:** Pulihkan daftar Weekly Plan, cegah pembuatan rencana kedua ketika hasil permintaan sebelumnya belum pasti, dan nonaktifkan Simpan Edit saat preview belum siap.

**Pendekatan:** Tangani kegagalan layanan sebagai ketidakcocokan versi aplikasi dengan skema database. Perbaiki dua perilaku form secara lokal dan verifikasi dengan mock sebelum deployment.

**Teknologi:** Prisma/PostgreSQL, Express, React, TypeScript, `node:test`.

**Acuan:** [Rencana perbaikan audit](2026-12-21-perbaikan-audit-weekly-plan-antrean-operator.md), khususnya Task 4 dan Task 6.

## Batas pelaksanaan

- Gunakan workspace utama `welding-production-control`, database `wpc/public`, backend port `4000`, dan frontend port `5173`. Jangan membuat lingkungan trial.
- Pemeriksaan database bersifat baca-saja. Migrasi dan restart layanan memerlukan persetujuan terpisah. Pertahankan Stage 4 mati.
- Gunakan mock untuk tes yang menulis. Jangan mengubah stok, Ledger, hasil cetak, atau data operasional saat verifikasi. Jangan push atau upload ke GitHub.

## 1. Pulihkan daftar Weekly Plan — 15–30 menit setelah jalur pemulihan disetujui

**Lokasi:** `backend/src/routes/weeklyPlan.ts`, `backend/prisma/schema.prisma`, `backend/prisma/migrations/20261221100000_weekly_plan_create_idempotency/migration.sql`.

- [x] Periksa `wpc/public` dalam transaksi `READ ONLY`. Cocokkan riwayat migrasi dan katalog dengan skema yang diminta backend aktif. Periksa kedua kolom `createRequestId` dan `createRequestFingerprint`, indeks unik `WeeklyProductionPlan_createRequestId_key`, serta kolom `active` di `WeeklyProductionPlanLine` dan `WeeklyProductionPlanDay`. Cek juga seluruh migrasi lain yang masih tertunda.
- [x] Identifikasi `HEAD 5fca46d` sebagai kandidat skema: empat field lokal yang hilang berasal dari satu-satunya migrasi tertunda. Ini belum membuktikan rilis layanan atau frontend terpasang cocok.
- [x] Setelah izin eksplisit, restart backend dari workspace utama dengan `STAGE4_OPERATIONS_ENABLED=false`. Frontend tetap berjalan di port `5173`.
- [x] Backup `wpc/public` sebelum migrasi ke `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-before-weekly-plan-idempotency-20261221T151149.dump` (100,529 bytes). `pg_restore --list` dan parse penuh lulus; restore aktual tidak diuji agar tidak membuat database trial.
- [x] Setelah daftar pending terkonfirmasi hanya satu, jalankan `npx --no-install prisma migrate deploy`. Migrasi `20261221100000_weekly_plan_create_idempotency` diterapkan; pemeriksaan katalog read-only mengonfirmasi kolom dan indeks.
- [ ] Verifikasi dengan akun yang sudah tersedia: `GET /api/weekly-plan` dan `GET /api/weekly-plan/:id` mengembalikan `200`, daftar dan detail tampil, serta draft yang sudah ada bisa dibuka tanpa disimpan. Pada rilis baru, pastikan `/api/weekly-plan/operations-status` mengembalikan `operationsEnabled: false`. Catat versi layanan dan status migrasi.

Hasil layanan: semua 35 migrasi sudah diterapkan. `/api/health` mengembalikan `200`; query Prisma read-only dengan `findMany` plus relasi PN/hari dan `count` berhasil (4 rencana, 1 sampel). `GET /api/weekly-plan` tanpa token mengembalikan `401`, jadi tampilan daftar/detail belum diverifikasi melalui akun.

Mempersempit `select` di daftar saja tidak cukup. Detail, relasi PN/hari, dan operasi lain juga memakai skema Prisma.

## 2. Perbaiki retry Buat terjadwal — bagian dari 30–45 menit perbaikan kode dan verifikasi

**Lokasi:** `frontend/src/pages/production/WeeklyPlanFormPage.tsx`, `frontend/src/lib/weeklyPlanFormState.ts`, `frontend/tests/weeklyPlanFormFlow.test.ts`.

**Kontrak:** Permintaan Buat terjadwal yang belum pasti mempertahankan pasangan `requestId` dan `input` pada `WeeklyPlanCreateRequest`. Perubahan form tidak mengubah pasangan itu atau mengalihkan retry ke `POST /api/weekly-plan`.

- [x] Tambahkan tes `uncertain scheduled create cannot fall back to draft after changing parts`. Tes kontrol memastikan rencana campuran tanpa permintaan tertunda tetap memakai draft.
- [x] Jalankan tes fokus sebelum perbaikan. Tes gagal karena helper mode retry belum ada; setelah implementasi, seluruh tes fokus lulus.
- [x] Dahulukan permintaan tertunda; retry memakai ID dan payload awal. Gate tertutup memblokir Simpan dan tidak menghapus ID pada respons `423`.
- [x] Jalankan tes fokus ulang. Helper dan wiring form membuktikan retry terjadwal serta draft campuran tanpa permintaan tertunda.

## 3. Blokir Simpan Edit saat preview belum siap

**Lokasi:** `frontend/src/pages/production/WeeklyPlanFormPage.tsx`, `frontend/tests/weeklyPlanFormFlow.test.ts`, `frontend/tests/weeklyPlanWorkspace.test.ts`.

**Kontrak:** Preview harus cocok dengan input terkini dan memiliki `operationalReady === true` sebelum `PATCH /api/weekly-plan/:id/scheduled` dikirim.

- [x] Tambahkan mock preview HTTP `200` dengan `operationalReady: false` dan `readinessBlockers: ['NO_RELEASABLE_UNITS']`. Tes source-level memeriksa tombol, alasan, dan guard sebelum PATCH; tes lama menjaga respons preview usang.
- [x] Jalankan tes sebelum perbaikan. Tes gagal karena guard readiness belum ada.
- [x] Pakai `isOperationallyReady` pada tombol dan handler. Tampilkan blocker dari preview terkini; jangan kirim PATCH saat preview belum siap.
- [x] Tes fokus lulus. Batas: tidak ada tes browser/render yang membuktikan interaksi UI atau PATCH secara runtime.

## 4. Kriteria penutupan

- [x] Jalankan tes, typecheck, build, dan `git diff --check` pada kedua paket/root. Backend 421/421; frontend 389/389; tidak ada gagal atau skip. Semua typecheck dan build lulus.
- [x] Catat status layanan terpisah. Migrasi dan restart backend selesai; query Prisma read-only lulus. Daftar/detail belum diverifikasi melalui akun.
- [x] Catat batas bukti: rollback penulisan antrean hari kedua, klaim cetak bersamaan, refresh tab tersembunyi saat gagal, dan interaksi UI belum diuji langsung. Unit test tidak menutup UAT.
