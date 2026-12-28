# Implementation Plan: Progress Kanban Tercetak dan Pembatalan Sebagian

Spec: `docs/riwayat/rencana/2026-12-24-weekly-plan-progress-selective-cancel-spec.md`
Tanggal: 2026-12-24

Aturan eksekusi:

- Kerjakan satu step saja. Setelah step selesai, berhenti dan laporkan file yang berubah, hasil test, dan URL/cek live. Tunggu konfirmasi pengguna sebelum step berikutnya.
- Tidak ada push/upload ke GitHub.
- Test otomatis tidak boleh memutasi database. Verifikasi live dilakukan read-only kecuali pengguna secara eksplisit menyetujui pemakaian antrean uji yang bisa dibuang.
- Pakai pola, helper, dan komponen yang sudah ada. Jangan menambah dependensi.

## Step 1: Backend progress read-only

File:

- Tambah `backend/src/modules/weekly-plan/weeklyPlanProgress.ts`: fungsi murni `buildWeeklyPlanProgress(planId, slots, generatedAt)` dan helper `summarizeProgress`. Mengikuti rumus di spec.
- Ubah `backend/src/modules/weekly-plan/weeklyPlanRoutes.ts`: tambah `GET /:id/progress` dengan role `admin` dan `leader`, query release slot + queue item rencana, panggil builder, `404` jika rencana tidak ada.
- Tambah `backend/tests/unit/weeklyPlanProgress.test.ts`: rencana tanpa rilis, rilis tanpa antrean, sebagian tercetak, semua tercetak, item `printing`/`unknown`, item diarsipkan, partial print (`printedQty > 0`), grouping line/PN/shift/date, total dan persen.

Test/cek:

```powershell
cd backend
npm test -- tests/unit/weeklyPlanProgress.test.ts
npm run typecheck
```

Verifikasi live read-only:

- `GET http://127.0.0.1:4000/api/weekly-plan/<id>/progress` dengan sesi Admin/Leader.
- Pastikan angka cocok dengan `QueueItem` di database `public` untuk rencana uji yang sudah dirilis.
- Cek rencana draft menampilkan `released: false` / `rows: []`.

STOP setelah Step 1. Tunggu pengguna.

## Step 2: UI progress per line/PN/shift/tanggal

File:

- Tambah `frontend/src/lib/weeklyPlanProgressView.ts`: tipe respons progress, mapper baris ke kelompok line/PN/shift/tanggal, format persen/sisa, dan lookup untuk kartu shift.
- Ubah `frontend/src/lib/weeklyPlanApi.ts`: tambah tipe dan `getWeeklyPlanProgress(planId)`.
- Ubah `frontend/src/pages/production/WeeklyPlanShiftCards.tsx`: tambah prop progress opsional; tampilkan `x/y Kanban tercetak`, persen, sisa, dan info belum dirilis pada kartu Shift 1/2 per tanggal/line/PN.
- Ubah `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`: muat progress bersama detail rencana, tampilkan ringkasan progress, tombol refresh progress; jangan pakai data preview.
- Tambah `frontend/tests/weeklyPlanProgressView.test.ts` dan perluas test kontrak UI yang relevan: pemetaan baris, label belum rilis, bebas dari data produksi selesai, dan pemakaian API progress.

Test/cek:

```powershell
cd frontend
npm test -- tests/weeklyPlanProgressView.test.ts
npm run typecheck
npm run build
```

Verifikasi live:

- Buka `http://127.0.0.1:5173/production/weekly-plan/<id>`.
- Bandingkan tampilan kartu Shift 1/2 dengan respons `GET /progress` dan data cetak yang ada.
- Pastikan cetak satu kanban uji (bila tersedia) menaikkan angka setelah refresh. Jangan ubah data hanya untuk mengetes.

STOP setelah Step 2. Tunggu pengguna.

## Step 3: Backend selective cancellation

File:

- Tambah `backend/src/modules/weekly-plan/weeklyPlanCancelItems.ts`: tipe input/response/blocker, predicate `queueItemCancelBlockReason` (pakai ulang aturan bukti yang sama dengan `weeklyPlanCancel.ts`/`weeklyPlanDelete.ts`), fungsi transaksi `cancelWeeklyPlanItems(id, input, actor)` dengan urutan kunci yang sama dan pengecekan evidence (QueuePrintJob, KanbanScanEvent, CompletedBox) di dalam transaksi.
- Ubah `backend/src/modules/weekly-plan/weeklyPlanRoutes.ts`: tambah `POST /:id/cancel-items` role `admin` dan `leader`, schema Zod `targetShift: 1|2`, `queueItemIds` array ID unik opsional, `reason` opsional maks 500. Map error ke `404`/`400`/`409` dengan `blockers`.
- Tambah `backend/tests/unit/weeklyPlanCancelItems.test.ts` dengan mock transaksi seperti `weeklyPlanCancel.test.ts`: sukses item terpilih, tolak item tercetak/printing/unknown/scan/box/job/plan lain/shift lain, mode semua mempertahankan item tercetak, tidak ada kandidat `409`, transaksi rollback saat jumlah update tidak cocok, history event dan revision increment, status rencana tidak berubah.
- Tambah test route/role di test unit route yang sudah ada: Admin dan Leader boleh, role lain `403`, body shift selain 1/2 `400`.

Test/cek:

```powershell
cd backend
npm test -- tests/unit/weeklyPlanCancelItems.test.ts
npm run typecheck
npm test
```

Verifikasi live read-only:

- Cek UI/endpoint belum dipakai untuk membatalkan data nyata tanpa izin pengguna.
- Bila pengguna menyetujui satu antrean uji yang bisa dibuang, uji request dengan item itu dan pastikan item lain, item tercetak, stok, dan riwayat cetak tidak berubah.

STOP setelah Step 3. Tunggu pengguna.

## Step 4: UI pembatalan sebagian dan akses Leader

File:

- Ubah `frontend/src/lib/weeklyPlanApi.ts`: tambah tipe input/response dan `cancelWeeklyPlanItems(planId, input)`.
- Tambah `frontend/src/components/weekly-plan/CancelWeeklyPlanItemsDialog.tsx`: pilih Shift 1/2, daftar item aktif shift terpilih, checkbox hanya untuk item `cancelable`, tombol pilih semua sisa belum tercetak, alasan opsional, ringkasan, state loading/error, tampilkan `preserved` setelah sukses.
- Ubah `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`: tombol `Batalkan Sebagian Antrean` untuk Admin/Leader pada rencana `approved` yang sudah rilis; buka dialog; setelah sukses muat ulang detail/progress/history; pastikan aksi Admin lama tidak terbuka untuk Leader.
- Ubah `frontend/src/data/navigation.ts`: izinkan Leader melihat menu `Rencana Mingguan` dan `Daftar Rencana`.
- Tambah/perluas test frontend: aturan visibilitas tombol Admin vs Leader, pemilihan shift, item tidak layak tidak terkirim, mode pilih semua, payload API, dan test akses navigasi.
- Pastikan route/get list/detail backend yang dipakai Leader hanya read-only ditambah endpoint progress dan cancel-items; jangan longgarkan endpoint Admin lain.

Test/cek:

```powershell
cd frontend
npm test -- tests/weeklyPlanCancelItemsUi.test.ts
npm run typecheck
npm run build
```

Verifikasi live:

- Login Admin dan Leader: halaman daftar/detail Weekly Plan bisa dibuka Leader tanpa tombol Admin.
- Dialog menampilkan Shift 1/2 dan status tombol item sesuai data nyata.
- Jangan submit pembatalan live tanpa persetujuan pengguna. Bila disetujui, pakai satu antrean uji dan verifikasi item tercetak tetap ada.

STOP setelah Step 4. Tunggu pengguna.

## Step 5: Verifikasi akhir dan penutup

File:

- Cek history event `cancel-queue-items` terbaca di tab History dengan ringkasan shift, jumlah dibatalkan, jumlah dipertahankan, dan alasan.
- Rapikan teks UI/error dan tambahkan test regresi yang kurang.
- Perbarui dokumen riwayat bila diperlukan.

Test/cek:

```powershell
cd backend
npm test
npm run typecheck

cd ../frontend
npm test
npm run typecheck
npm run build

cd ..
git diff --check
git status --short
```

Verifikasi live:

- Progress tampil benar sebelum dan sesudah cetak (bila ada item uji).
- Pembatalan sebagian (bila disetujui pengguna) hanya mengarsipkan item belum tercetak pada shift terpilih; item tercetak, stok, dan data lain tetap.
- Leader hanya melihat aksi progress + batalkan sebagian; Admin tetap bisa aksi lama.
- Tidak ada push/upload ke remote.

STOP setelah Step 5. Serahkan ringkasan perubahan dan hasil verifikasi.
