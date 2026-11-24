# Desain: Cetak 4 Kanban per Lembar A4 dan Mode Thermal

Tanggal: 2026-11-24
Branch: `wpc-p1-p3-audit-fixes`
Status: menunggu persetujuan

## Maksud

Leader melaporkan label yang tampil di preview dan hasil cetak terlalu besar, menyerupai seluruh kertas A4. Kanban yang diharapkan berbentuk persegi panjang kecil. Satu lembar A4 harus memuat 4 kanban. Printer di lapangan belum diputuskan: bisa thermal kecil, bisa A4 dengan pemotongan otomatis. Perangkat lunak harus siap untuk keduanya tanpa ditulis ulang.

## Yang diputuskan dalam diskusi

1. Untuk sekarang: 4 kanban per lembar A4, susunan 2 kolom × 2 baris.
2. Preview menampilkan **satu label saja pada ukuran fisiknya**, bukan seluruh lembar dan bukan selebar kartu halaman.
3. Mode thermal **disiapkan sekarang**, sebagai pilihan pengaturan. Default tetap A4 4 label.
4. Pendekatan yang dipilih: **frontend merangkai 4 label menjadi satu PNG A4**, lalu mengirim satu PNG ke backend untuk dicetak sekali (pendekatan A).
5. Pemilihan perangkat keras tetap keputusan pengguna. Software tidak menentukan merek atau mekanisme potong printer.
6. A4 4 label dipakai sebagai **ujian sementara**, bukan keputusan akhir media cetak. Mode thermal tetap disiapkan supaya pergantian nanti cukup mengubah pengaturan, tanpa menulis ulang kode.

## Temuan yang mendasari desain

1. `createKanbanLabelPng` menghasilkan satu PNG 900×1200 untuk `labelSize=60x80`.
2. `KanbanLabelPreview` menampilkan PNG itu dengan CSS `width: 100%`. Di halaman Settings lebar rendered ≈1390 px, sehingga tampak seperti kertas penuh.
3. `spoolPngToPrinter` menggambar PNG ke `$e.PageBounds` dengan margin nol. Jika driver mengabaikan `PaperSize` custom 236×315 hundredths-inch, gambar mengikuti kertas A4 driver. Inilah penyebab hasil cetak membesar.
4. `PrintingSettings` belum punya mode cetak. `labelSize` dipakai backend untuk menentukan `PaperSize`.
5. Izin cetak saat ini benar dan tidak diubah: `operator_assy`, `operator_sub_assy`, `operator_both`, `leader`. Admin tidak bisa mencetak.

## Tujuan

- Cetak default: satu lembar A4 berisi 4 label identik, masing-masing 105 × 148,5 mm.
- Mode thermal: satu label per kertas/potongan, ukuran mengikuti `labelSize` (`100x150`, `80x100`, `60x80`).
- Pengaturan mode cetak tersedia di Settings – Barcode & Printing, default `a4_4up`.
- Preview menampilkan satu label dengan ukuran fisik sesuai mode aktif, bukan gambar yang diregangkan.
- Tombol uji cetak leader memakai mode dan ukuran yang sudah tersimpan.
- Alur cetak produksi operator memakai mode yang sama dengan preview.

## Bukan tujuan

- Memilih, membeli, atau mensimulasikan perangkat keras printer.
- Mengendalikan pisau auto-cut printer thermal atau A4.
- Mengubah daftar peran yang boleh mencetak.
- Menjamin ukuran fisik di layar monitor; browser memetakan `mm` memakai DPI sistem.
- Mengklaim ukuran kertas atau keterbacaan QR sebagai PASS tanpa pengukuran fisik.

## Anti-tujuan

- Kembali ke satu label yang digambar penuh ke halaman.
- Preview yang hanya "mirip" dengan hasil cetak.
- Mode thermal yang memakai ukuran A4, atau sebaliknya.

## Pendekatan yang dipertimbangkan

### A. Rangkai 4 label di frontend, cetak satu PNG A4 (dipilih)

Satu fungsi renderer label menghasilkan PNG untuk satu sel. Frontend menyalin PNG itu ke 4 kuadran kanvas A4. Backend menerima satu PNG dan memakai `PaperSize` A4 standar. Mode thermal mengirim PNG satu label dan memakai `PaperSize` sesuai `labelSize`.

Kelebihan: preview satu label benar-benar potongan dari hasil cetak; satu job spool; tidak ada duplikasi tata letak di PowerShell; izin tidak berubah.

Kekurangan: payload PNG lebih besar. Batas `express.json` saat ini 2 MB harus diverifikasi dengan PNG nyata.

### B. Rangkai 4 label di backend

Frontend mengirim satu PNG label; PowerShell menggambarnya 4 kali ke halaman A4.

Kelebihan: payload kecil.

Kekurangan: tata letak lembar hidup di backend, sedangkan preview di frontend. Risiko preview dan cetak beda lagi — masalah yang sedang diperbaiki. Ditolak.

### C. Empat job spool terpisah

Tiap label dikirim sebagai job sendiri memakai `PaperSize` custom.

Kelebihan: tidak perlu merangkai gambar.

Kekurangan: tidak menghasilkan satu lembar A4, dan tetap bergantung pada driver menerima ukuran custom — penyebab bug sekarang. Ditolak.

## Keputusan desain

1. **Tambah mode cetak.** `PrintingSettings.printMode: 'a4_4up' | 'thermal_single'`. Default `a4_4up`. Di backend, schema zod memakai `.default('a4_4up')` supaya data lama yang belum punya field tetap terbaca lengkap, bukan jatuh ke semua default. Kontrak `POST /printing/spool` tidak berubah: body tetap `{ printerId, pngBase64 }`, backend selalu membaca mode dari `AppSetting`. Mode yang belum disimpan tidak bisa sampai ke printer. Nilai default `thermal_single` di `SpoolInput` hanya untuk pemanggil unit lama yang tidak mengirim mode.
2. **Ukuran A4.** Ambil bentuk A4 bawaan driver: `PrinterSettings.PaperSizes` dengan `Kind -eq A4`, lalu set ke `DefaultPageSettings.PaperSize`. Jika driver tidak menyediakan bentuk A4, gunakan `827 × 1169` hundredths-inch sebagai cadangan. Margin nol, gambar ke `PageBounds`. Pemeriksaan pada `RICOH MP C4504` menunjukkan bentuk bawaan `KIND=A4 NAME=A4 W=827 H=1169`. Membuat `PaperSize` custom justru memicu bug driver yang sedang diperbaiki.
3. **Ukuran sel A4.** Tiap label 105 × 148,5 mm. PNG satu sel 900 × 1273 px (rasio mengikuti mm). PNG lembar 1800 × 2546 px, berisi 4 salinan pada koordinat `(0,0)`, `(900,0)`, `(0,1273)`, `(900,1273)`.
4. **Renderer tunggal.** `createKanbanLabelPng` menerima media `LabelSize | 'a4_cell'`. Fungsi baru `createA4SheetPng(data, qrCanvas)` memanggil renderer itu sekali, lalu menggambar hasilnya 4 kali. Isi label tidak boleh dibuat ulang di tempat lain.
5. **Preview satu label.** `KanbanLabelPreview` memilih media: `a4_cell` saat `printMode='a4_4up'`, jika tidak `labelSize`. Gambar ditampilkan dengan lebar dan tinggi dalam `mm` memakai gaya inline. CSS `width: 100%` dihapus. Keterangan singkat menyebut "1 dari 4 label per lembar A4" saat mode A4.
6. **Semua jalur cetak ikut mode.** Tombol uji cetak leader dan alur spool produksi operator sama-sama memilih PNG lembar A4 saat mode `a4_4up`, dan PNG satu label saat mode `thermal_single`. Backend membaca `printMode` dari `AppSetting` untuk memilih `PaperSize`.
7. **Pengaturan UI.** Tambah select "Mode cetak" dengan dua pilihan. `labelSize` tetap tersimpan dan dipakai mode thermal; beri catatan bahwa ukuran label dipakai pada mode thermal. Tidak menambah endpoint.
8. **Arti `copies`.** `copies` tetap berarti jumlah lembar yang dicetak. Mode A4 dengan `copies=2` menghasilkan 2 lembar A4, yaitu 8 label. Backend meneruskan nilai itu apa adanya ke `PrinterSettings.Copies`; tidak ada konversi menjadi jumlah label. Mode thermal memakai arti yang sama untuk lembar/potongan label.
9. **Notifikasi uji cetak.** Mode A4 menyebut "A4 · 4 label per lembar" dan jumlah lembar dari `copies`; mode thermal menyebut ukuran `labelSize` dan jumlah salinan. Tidak menyebut PASS fisik.
10. **Batas payload.** PNG A4 harus diukur setelah dibuat. Jika melebihi 2 MB, turunkan resolusi kanvas lembar sebelum mengirim, bukan menaikkan batas API.

## Dampak ke kode

- `frontend/src/lib/settingsApi.ts`: tambah `printMode` pada tipe.
- `frontend/src/lib/kanbanLabelSize.ts`: tambah media `a4_cell`, ukuran piksel, dan ukuran fisik mm.
- `frontend/src/lib/kanbanLabelImage.ts`: terima media `a4_cell`; fungsi merangkai lembar A4.
- `frontend/src/components/ui/KanbanLabelPreview.tsx`: pilih media menurut mode, tampilkan satu label dalam mm.
- `frontend/src/styles/pages.css`: hapus regangan `width: 100%`.
- `frontend/src/pages/settings/PrintingPage.tsx`: select mode, notifikasi, PNG uji sesuai mode.
- `frontend/src/pages/production/ProductionQueuePage.tsx`: PNG spool sesuai mode.
- `backend/src/lib/printingSettings.ts`: schema, default, dan tipe `PrintMode`.
- `backend/src/lib/printSpool.ts`: `SpoolInput.printMode`, `PaperSize` A4.
- `backend/src/routes/printing.ts`: teruskan `printMode` ke spool.
- Test: backend `printSpool.test.ts`, `printingSettings.test.ts`; frontend `kanbanLabelSize.test.ts`, `a4Sheet.test.ts` baru, `kanbanLabelPreview.test.ts`, `testPrint.test.ts`, `directPrint.test.ts`.

## Cara kerja TDD

1. Tulis test yang gagal lebih dulu untuk setiap perubahan.
2. Implementasi paling kecil sampai test lulus.
3. Jalankan backend test, frontend test, typecheck keduanya, dan build frontend.
4. Uji langsung sebagai leader di `http://localhost:5273`: simpan mode A4, uji cetak, periksa HTTP 200 dan event 307.
5. Ukur dan hitung label fisik diserahkan kepada pengguna. Agent tidak mengklaim PASS fisik.

## Yang diserahkan ke builder

- Nama variabel, letak select, dan teks notifikasi mengikuti pola halaman yang ada.
- Cara menggambar 4 kuadran memakai API canvas standar yang sudah dipakai `kanbanLabelImage.ts`.
- Strategi test source atau mock canvas disesuaikan dengan pola test frontend yang ada.

## Persetujuan

Desain ini perlu `SETUJU` sebelum rencana implementasi dibuat.
