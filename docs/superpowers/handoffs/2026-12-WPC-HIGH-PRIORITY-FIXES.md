# WPC Stage 2 — Perbaikan Temuan High (H-01 s.d. H-06)

Tanggal: 2026-12-10
Repo: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`
Branch: `main`
Baseline commit: `f6da7ba`
Status: perubahan Stage 1 dan Stage 2 masih **uncommitted**. Tidak ada commit atau push.

## 1. Ringkasan

Semua enam temuan High sudah diimplementasikan dan diuji dengan test otomatis yang tersedia.
Verifikasi fisik printer, scanner, dan browser end-to-end belum dilakukan karena perangkat tidak tersedia.

Stage 1 (C-01 dan C-02) tidak diubah pada sesi ini.

## 2. Hasil per temuan

### H-01 — Pemulihan status cetak `unknown` / `printing`

- Logika baru di `backend/src/lib/printRecovery.ts`:
  - dua aksi eksplisit: `mark-failed` dan `confirm-printed`;
  - alasan wajib, minimal 5 karakter;
  - `confirm-printed` mencatat satu Store In di transaksi yang sama dan memakai referensi idempotensi;
  - `mark-failed` mempertahankan riwayat job dan mengembalikan item ke `pending` agar alur cetak resmi bisa dipakai lagi;
  - item `archived`, `complete`, atau job yang masih `sending` diblokir.
- Route `POST /api/printing/print/recover` hanya untuk `admin`, dengan audit log.
- UI Admin di `frontend/src/pages/settings/PrintingPage.tsx`:
  - daftar job dengan status `sending` / `unknown`;
  - tidak ada tombol "Cetak Ulang" otomatis;
  - alasan wajib dan konfirmasi eksplisit sebelum tindakan.
- Frontend API di `frontend/src/lib/printingApi.ts`.
- Tidak ada retry otomatis untuk status yang belum pasti.

### H-02 — Laporan dan matriks permission memakai data mock

- `frontend/src/lib/reportApi.ts` baru: `getProductionReport`, `getNgReport`, `getMaterialUsage`.
- `ProductionReportPage.tsx`, `NgReportPage.tsx`, dan `MaterialUsagePage.tsx` sekarang membaca API nyata:
  - `/api/report/production`
  - `/api/report/ng`
  - `/api/report/material-usage`
- `MaterialUsagePage` memisahkan `plannedPcs`, `requestedPcs`, `consumedPcs`, `returnedPcs`, `netPcs`.
- Backend `backend/src/lib/reportUsage.ts`:
  - qty ledger `Collect Pickup` yang negatif dinormalisasi menjadi pcs keluar positif;
  - reversal hanya mengurangi movement material asal (`Collect Pickup` / `Return Accepted`);
  - reversal `Store In` tidak lagi mengubah material usage.
- `RolesPermissionsPage.tsx` sekarang menurunkan matriks dari `data/navigation.ts`, sumber akses yang benar-benar dipakai sidebar dan route guard. Matriks mock dihapus.
- Mock `dailyProductionTrend`, `productionReportRows`, `ngReasonRows`, `materialUsageRows`, dan `permissionMatrix` dihapus dari `frontend/src/data/mock.ts`.
- Halaman menampilkan "belum tersedia" untuk data yang memang tidak ada di backend (target FSS, kategori penyebab NG, NG rate tanpa data OK). Tidak ada angka contoh yang dicampur dengan data nyata.

### H-03 — Operator bisa membaca antrean semua line

- `scanPending.ts` memakai scope `scoped` / `denied`; snapshot, count, dan event terbaru difilter sebelum response.
- `scan.ts` memakai `scanQueueScope`; `/scan/pending` dan snapshot SSE memakai scope yang sama.
- `queueAccess.ts` menyediakan `operatorQueueWhere` dan `visibleQueueItems`.
- `GET /production/queue`, reorder, label, dan mutasi memakai filter/otorisasi area.
- Supplier material count dan latest event ditolak untuk operator.
- Area operator yang tidak valid bersifat fail-closed.

### H-04 — Nomor antrean rawan duplikat

- Nomor antrean memakai scope global.
- `QUEUE_NUMBER_LOCK_SQL` (advisory lock) dipakai saat membuat item dan saat reorder.
- Reorder dua fase: nomor sementara negatif, lalu `1..n` di dalam satu transaksi.
- Data historis tidak dinomori ulang.
- Tidak ada migration atau unique constraint baru.

### H-05 — Jam shift bisa diedit tetapi diabaikan logika scan

- `OFFICIAL_SHIFT_WINDOWS` di `backend/src/lib/collectShift.ts`:
  - Shift 1 `07:30–20:29`;
  - Shift 2 `20:30–07:29`;
  - waktu Asia/Jakarta.
- `POST /master/shifts` dan `PATCH /master/shifts/:id` memaksa jam resmi untuk nama shift yang dikenali. Jam palsu tidak disimpan.
- `ShiftsPage.tsx` menampilkan jam sebagai teks read-only dan menjelaskan aturan sistem.
- Menonaktifkan satu shift hanya menolak scan pada shift tersebut; shift lain tetap berjalan dan shift target tetap menerima antrean.

### H-06 — Backup otomatis tidak pernah berjalan

- `backend/src/lib/backup.ts`:
  - `runBackup` memakai temp file `.tmp`, lalu rename atomik setelah dump sukses;
  - retensi hanya dijalankan setelah backup sukses;
  - audit sukses dan gagal;
  - password hanya lewat environment `PGPASSWORD`, tidak masuk argv;
  - `withBackupLock` memakai advisory lock pada satu koneksi yang dipin;
  - `startBackupScheduler` berjalan tiap menit, menghitung jadwal Asia/Jakarta, dan tidak mematikan server saat gagal.
- `settings.ts`: backup manual dan otomatis memakai lock yang sama; backup yang overlap mengembalikan 409.
- Download backup hanya `admin`.
- Retensi file lama hanya setelah backup sukses.
- Scheduler dimulai dari `server.ts`.

## 3. Checklist 13 poin permintaan

| # | Item | Status |
|---|------|--------|
| 1 | H-01: pemulihan Admin manual, tanpa retry otomatis, tanpa tombol cetak ulang langsung, satu Store In saat konfirmasi, riwayat gagal tetap ada, blokir saat status spooler belum pasti | Selesai, teruji otomatis; verifikasi printer fisik belum |
| 2 | H-03: filter area di backend sebelum response untuk REST, SSE, snapshot awal/reconnect, detail, dan reorder | Selesai, teruji otomatis |
| 3 | H-04: scope nomor antrean konsisten, advisory lock, reorder dua fase, tanpa renumber data historis, tanpa migration | Selesai, teruji otomatis |
| 4 | H-05: jam shift read-only di UI, jam palsu tidak disimpan, menonaktifkan satu shift tidak menghentikan semua scan | Selesai, teruji otomatis |
| 5 | H-06: reuse layanan backup, jadwal Jakarta, lock singleton, audit sukses/gagal, tidak crash, retensi setelah sukses, file atomik, password tidak di argv/log, download Admin-only | Selesai, teruji otomatis; `pg_dump` nyata tidak dijalankan |
| 6 | H-02: API nyata untuk Production, NG, Material Usage; planned/requested/consumed terpisah; matriks permission nyata; tidak mencampur mock dengan data nyata | Selesai, teruji otomatis |
| 7 | UI konsisten tema Welding Department oranye; tidak ada status hijau sebelum backend sukses | Selesai di halaman yang diubah; verifikasi visual browser belum |
| 8 | Stage 1 C-01/C-02 tidak diubah | Ya |
| 9 | Tidak reset/TRUNCATE DB, tidak mengubah `DATABASE_URL`, tidak membuat schema trial, tidak memakai fixture produksi | Ya |
| 10 | Tidak menjalankan migration produksi dan tidak membuat migration baru | Ya |
| 11 | `TODO_FIXES.md` tidak diubah; tidak menghapus data operasional/historis | Ya |
| 12 | Regresi: test backend, test frontend, typecheck backend/frontend, build frontend, lint, `prisma validate`, `git diff --check` | Lulus kecuali lint: repo tidak punya konfigurasi/script lint |
| 13 | Tidak commit dan tidak push ke GitHub | Ya |

## 4. Hasil verifikasi

Dijalankan pada 2026-12-10:

```text
backend npm test        : tests 335, pass 335, fail 0
backend npm run typecheck: exit 0
frontend npm test       : tests 190, pass 190, fail 0
frontend npm run typecheck: exit 0
frontend npm run build  : exit 0, 1778 modules transformed
npx prisma validate     : "The schema at prisma\schema.prisma is valid"
git diff --check        : exit 0
```

Lint tidak dijalankan karena repo tidak memiliki file konfigurasi ESLint dan tidak ada script `lint` di `backend/package.json` maupun `frontend/package.json`.

Script test frontend resmi ditambahkan di `frontend/package.json`:

```json
"test": "node ../backend/node_modules/tsx/dist/cli.mjs --test tests/*.test.ts"
```

Empat test frontend usang dibersihkan:

- `tests/menuRoles.test.ts`: asersi route `/production/allocation` yang sudah tidak ada dihapus.
- `tests/queueAllocation.test.ts`: file dihapus karena modul `src/lib/queueAllocation` sudah tidak ada.
- `tests/queueLabelPrint.test.ts`: dua asersi markup lama disesuaikan dengan tombol admin dan kondisi disable saat ini.

Test baru:

- `tests/printRecoveryUi.test.ts`: UI recovery Admin-only, tanpa tombol cetak ulang, alasan wajib, dua aksi eksplisit.
- `tests/reportApiWiring.test.ts`: tiga halaman laporan memakai API nyata, bukan mock; material usage memisahkan planned/requested/consumed/returned/net; matriks role memakai navigasi nyata.

## 5. Batasan dan yang belum diverifikasi

- Belum ada verifikasi fisik printer, scanner, dan browser end-to-end.
- `pg_dump` nyata tidak dijalankan. Perilaku path `pg_dump` bergantung environment Windows.
- Belum ada pengujian beban untuk advisory lock antrean dan backup.
- Halaman laporan belum diuji dengan database berisi data produksi nyata; pengujian hanya memakai data yang ada dan unit test helper.
- Tampilan visual halaman yang diubah belum dicek di browser pada resolusi tablet.
- Rename shift di luar nama `Shift 1` / `Shift 2` tidak dipetakan oleh backend. Shift seperti itu tidak dipakai logika scan; jam resmi hanya dipaksa untuk nama yang dikenali.

## 6. File utama yang berubah

Backend:

- `backend/src/lib/printRecovery.ts` (baru)
- `backend/src/routes/printing.ts`
- `backend/src/lib/scanPending.ts`
- `backend/src/routes/scan.ts`
- `backend/src/lib/queueAccess.ts`
- `backend/src/lib/queue.ts`
- `backend/src/routes/production.ts`
- `backend/src/lib/collectShift.ts`
- `backend/src/routes/master.ts`
- `backend/src/lib/backup.ts` (baru)
- `backend/src/routes/settings.ts`
- `backend/src/server.ts`
- `backend/src/lib/reportUsage.ts` (baru)
- `backend/src/routes/report.ts`
- `backend/src/lib/ledgerReversal.ts` (baru)
- `backend/src/lib/queueLifecycle.ts` (baru)

Frontend:

- `frontend/src/lib/reportApi.ts` (baru)
- `frontend/src/lib/printingApi.ts`
- `frontend/src/pages/reports/ProductionReportPage.tsx`
- `frontend/src/pages/reports/NgReportPage.tsx`
- `frontend/src/pages/reports/MaterialUsagePage.tsx`
- `frontend/src/pages/users/RolesPermissionsPage.tsx`
- `frontend/src/pages/settings/PrintingPage.tsx`
- `frontend/src/pages/master/ShiftsPage.tsx`
- `frontend/src/data/mock.ts`
- `frontend/package.json`

Test:

- `backend/tests/reportUsage.test.ts`
- `backend/tests/backupScheduler.test.ts`
- `backend/tests/printRecovery.test.ts`
- `backend/tests/queueAccess.test.ts`
- `backend/tests/queueNumbering.test.ts`
- `backend/tests/shiftWindows.test.ts`
- `backend/tests/collectShift.test.ts`
- `frontend/tests/printRecoveryUi.test.ts` (baru)
- `frontend/tests/reportApiWiring.test.ts` (baru)
- `frontend/tests/menuRoles.test.ts`
- `frontend/tests/queueLabelPrint.test.ts`
- `frontend/tests/queueAllocation.test.ts` (dihapus)

## 7. Langkah berikutnya

1. Verifikasi browser di `http://127.0.0.1:5173/` untuk halaman laporan, PrintingPage Admin recovery, dan ShiftsPage.
2. Uji satu siklus printer nyata untuk `unknown` -> `confirm-printed` dan `unknown` -> `mark-failed`.
3. Uji backup manual sekali di environment yang punya `pg_dump`, lalu cek file dan audit log.
4. Lanjutkan temuan Medium setelah Stage 2 disetujui.
5. Commit lokal boleh dilakukan setelah pengguna meninjau; push tetap dilarang.
