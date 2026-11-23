# Desain — Registrasi Printer Database dan Ukuran Label

## Konteks

Cetak langsung sudah bekerja, tetapi ada tiga masalah:

1. Preview form Kanban Configuration masih memakai markup lama tanpa logo dan QR.
2. Pengaturan ukuran, resolusi, salinan, dan simbologi di Settings – Barcode & Printing tersimpan di `AppSetting`, tetapi belum dipakai saat cetak.
3. Spooler memakai daftar printer hardcode di `backend/src/lib/printSpool.ts` dan `frontend/src/pages/production/ProductionQueuePage.tsx`. Tabel `Device` tidak pernah dicek. Printer bisa mencetak tanpa terdaftar.

Server yang sedang dipakai pengguna juga bukan worktree ini. Proses Vite dan backend menunjuk `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`. Modul yang disajikan masih memakai `window.print()` dan tidak punya `KanbanLabelPreview`. Itu penyebab preview tanpa logo di browser pengguna.

## Keputusan

### 1. Preview

Semua preview Kanban memakai `KanbanLabelPreview`. Preview form Kanban Configuration tidak boleh mempertahankan markup `.kanban-config-preview__label`. Perbaikan ini sudah diterapkan dan diuji.

### 2. Registrasi printer

- Tambah kolom `Device.windowsPrinterName: String?`.
- Tambah endpoint backend `GET /api/printing/windows-printers` untuk membaca nama printer lokal Windows lewat PowerShell `Get-Printer | Select-Object -ExpandProperty Name`. Endpoint hanya untuk `admin` dan `leader`.
- Form Device Management: saat tipe `Printer`, tampilkan dropdown “Nama printer Windows” yang diisi dari endpoint tersebut. Admin memilih salah satu nama hasil deteksi. Nama disimpan persis di `windowsPrinterName`.
- Endpoint spool menerima `printerId`, bukan nama printer bebas:
  - cari `Device` berdasarkan `printerId`;
  - wajib bertipe `Printer`;
  - wajib berstatus `online`;
  - wajib punya `windowsPrinterName`;
  - spool memakai `windowsPrinterName` dari database.
- Dropdown printer di Production Queue diisi dari `GET /api/users/devices`, difilter ke Printer `online` yang punya `windowsPrinterName`.
- Daftar hardcode dihapus. Yang diizinkan mencetak adalah printer yang terdaftar, online, dan Namanya masih dikenal Windows.
- Backend tetap harus berjalan di PC yang sama dengan printer.

### 3. Ukuran dan salinan cetak

- `labelSize` dan `copies` dibaca backend dari `AppSetting` saat spool, bukan dipercaya dari browser.
- `labelSize` diterjemahkan ke `System.Drawing.Printing.PaperSize` saat membuat `PrintDocument`:
  - `100x150` → `3937 × 5906` hundredths of inch;
  - `80x100` → `3150 × 3937`;
  - `60x80` → `2362 × 3150`.
- `copies` diset lewat `$doc.PrinterSettings.Copies`.
- Kanvas PNG tetap `900 × 1300`. Rasio gambar dijaga oleh driver printer; perubahan fisik mengikuti `PaperSize`.
- `dpi` dan `symbology` tetap tersimpan, tetapi tidak mengubah hasil cetak pada desain ini. DPI dikendalikan driver printer. Simbologi saat ini tetap QR karena payload Kanban dibaca dari QR.

### 4. Alur konfigurasi

1. Backend jalan di PC yang terhubung ke printer.
2. Admin buka Device Management, tambah device bertipe `Printer`.
3. Pilih nama printer hasil auto-detect, isi lokasi, status `online`, dan opsional set default.
4. Simpan. Printer sekarang terdaftar di database.
5. Kanban Configuration boleh memilih printer itu. Production Queue menampilkan printer terdaftar yang online.
6. Operator memilih printer lalu mencetak. Backend memvalidasi device sebelum spool.

Jika belum ada printer terdaftar, tombol cetak tidak boleh mengirim permintaan spool dan UI harus memberi pesan untuk mendaftarkan printer terlebih dahulu.

## Pengujian

- TDD: test baru harus gagal sebelum kode produksi.
- Backend: parser daftar printer Windows, validasi `printerId`, paper size, copies, dan role endpoint auto-detect.
- Frontend: form Device memakai dropdown auto-detect, Production Queue tidak punya daftar hardcode dan mengirim `printerId`.
- Database: migrasi hanya dijalankan pada schema `wpc_audit`. Tidak menulis schema `public`.
- Verifikasi akhir: backend, frontend, typecheck, build, dan laporan bahasa Indonesia diperbarui.

## Batasan

- Tidak ada klaim PASS untuk kertas fisik sampai ada bukti baru dari pengguna.
- Auto-detect hanya bekerja jika backend jalan di Windows dan PowerShell tersedia.
- Beberapa driver printer bisa mengabaikan `PaperSize` kustom. Perlu uji fisik untuk memastikan ukuran kertas benar-benar berubah.
