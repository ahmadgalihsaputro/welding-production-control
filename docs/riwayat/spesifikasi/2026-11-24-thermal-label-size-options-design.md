# Thermal label size options — design (2026-11-24)

## Intent

Printer thermal lapangan belum diputuskan. Leader perlu memilih lebar dan panjang kertas thermal lewat dua dropdown terpisah. Preview, uji cetak, dan cetak produksi harus mengikuti pilihan itu tanpa mengubah mode A4 4 label.

## Goals

- Dropdown lebar: `58`, `80`, `100`, `110` mm.
- Dropdown panjang: `80`, `100`, `130`, `140` mm.
- Kombinasi apa pun dari kedua dropdown menjadi ukuran label thermal.
- Pasangan yang disebut pengguna (`58×80`, `80×100`, `100×130`, `110×140`) termasuk di dalamnya.
- Ukuran lama `100x150`, `80x100`, `60x80` tetap diterima agar pengaturan tersimpan tidak rusak.
- Satu renderer dipakai preview, uji cetak, dan spool produksi.

## Non-goals

- Editor tata letak label, ukuran QR, teks perusahaan, jenis atau ukuran font.
- Deteksi otomatis ukuran kertas dari printer.
- Kolom baru di tabel database; nilai tetap satu field JSON `printing.value.labelSize`.
- Perubahan pada mode `a4_4up`, ukuran sel `105 × 148,5 mm`, atau tata letak 2 × 2.
- Klaim keterbacaan QR atau kesesuaian kertas fisik tanpa uji lapangan.

## Constraints

- Field `labelSize` saat ini bertipe string pasangan `WxH` di backend dan frontend.
- Backend memakai zod di `printingSettings.ts`; `paperSizeFor` mengubah mm ke hundredths of inch.
- Frontend memakai `LABEL_IMAGE_SIZES` dan `LABEL_PHYSICAL_MM` di `kanbanLabelSize.ts`.
- Renderer `createKanbanLabelPng` memakai kanvas lebar `900` px dan koordinat tetap.
- Ruang aman atas `SAFE_TOP_PX = 160` sudah ditambahkan untuk mengatasi potongan tepi Epson L360.
- Ukuran fisik dihasilkan dari rasio `height/width`; lebar kanvas `900` px dipertahankan.

## Approaches

### A. Perluas enum `labelSize` (ditolak)

Menambah tiga nilai pasangan tetap ke enum dan peta yang ada. Diff paling kecil, tetapi tidak benar-benar memisahkan lebar dan panjang. Pengguna harus memilih dari daftar pasangan yang sudah jadi. Pendekatan ini awalnya direkomendasikan, lalu pengguna memilih B.

### B. Dua dropdown yang membentuk `labelSize` (dipilih)

UI menyimpan dua nilai terpisah, lalu menggabungkannya menjadi string `WxH` untuk field `labelSize` yang sudah ada. Backend memvalidasi string terhadap daftar kombinasi yang diizinkan. Helper frontend menghitung ukuran PNG dan ukuran fisik dari string itu. Renderer menskalakan isi label bila tinggi kanvas tidak cukup.

Alasan memilih B: pengguna ingin memilih lebar kertas dan panjang potongan secara terpisah karena printer thermal belum diputuskan. Field penyimpanan tetap satu, sehingga tidak ada migrasi database.

## Design

### Penyimpanan dan validasi

- `labelSize` tetap string, format `${widthMm}x${heightMm}`.
- Daftar diizinkan backend: hasil kartesius lebar `58/60/80/100/110` × panjang `80/100/130/140/150`. Ini mencakup legacy `100x150`, `80x100`, `60x80` dan mencegah kombinasi seperti `60x100` ditolak saat pengguna mengubah satu dropdown saja.
- Daftar dropdown normal hanya `58/80/100/110` × `80/100/130/140`. Nilai `60` atau `150` muncul hanya sebagai opsi sementara bila nilai tersimpan memakainya.
- Backend `printingSettingsSchema` memakai validator string dengan `refine` terhadap daftar itu. `readPrintingSettings` tetap jatuh ke default bila nilai tidak dikenal.
- `paperSizeFor` tidak memakai peta statis. Ia mem-parse `WxH`, lalu menghitung `round(mm / 25.4 * 100)` untuk tiap sisi.
- Tidak ada perubahan pada schema Prisma atau migrasi.

### UI

- Settings – Barcode & Printing tetap memakai satu `Field` untuk ukuran label.
- Field itu berisi dua `<select>`: lebar dan panjang.
- State `pending` tetap menyimpan satu `labelSize`. Kedua dropdown membaca dan menurunkan nilai dari string itu.
- Nilai legacy `60x80` dan `100x150` punya komponen di luar daftar dropdown. Bila komponen itu belum diubah, dropdown menyisipkan satu opsi sementara berlabel `Legacy · 60 mm` atau `Legacy · 150 mm` dan memilihnya. Opsi sementara hilang setelah pengguna memilih nilai lain. Aturan ini mencegah pengaturan lama tertimpa saat Simpan pertama.
- Notifikasi uji cetak thermal menampilkan `${width} × ${height} mm`.
- Dropdown lebar dan panjang tidak muncul sebagai pengaturan baru di `AppSetting`.

### Helper frontend

- `LabelSize` menjadi union template literal dari kombinasi yang diizinkan ditambah legacy.
- `parseLabelSize(size)` mengembalikan `{ width, height }` dalam mm.
- `labelImageSize(size)` mengembalikan `{ width: 900, height: round(900 * heightMm / widthMm) }`.
- `LABEL_PHYSICAL_MM` dihitung dari `parseLabelSize`, bukan peta statis.
- `a4_cell` tetap `{ width: 900, height: 1273 }` untuk PNG dan `{ width: 105, height: 148.5 }` untuk mm.

### Renderer

- Kanvas sel label memakai lebar `900` px dan tinggi hasil `labelImageSize`.
- Isi label tetap digambar pada koordinat yang ada, dimulai setelah `ctx.translate(0, SAFE_TOP_PX)`.
- Sebelum menggambar isi, renderer menghitung `scale = min(1, (HEIGHT - SAFE_TOP_PX - BOTTOM_SAFE_PX) / CONTENT_BOTTOM_PX)` dengan `BOTTOM_SAFE_PX = 40` dan `CONTENT_BOTTOM_PX = 830`.
- Renderer menerapkan `ctx.scale(scale, scale)` setelah translate. Semua teks, logo, dan QR ikut terskalakan.
- Mode `a4_4up` memakai `a4_cell`; tinggi `1273` px membuat `scale = 1`, sehingga cetakan A4 yang sudah terverifikasi tidak berubah.
- `createA4SheetPng` tetap menyalin satu PNG sel ke empat kuadran.

### Dampak ke jalur lain

- `KanbanLabelPreview` membaca `labelSize` lalu memakai `LABEL_PHYSICAL_MM` untuk gaya `mm` dan renderer yang sama untuk PNG.
- `ProductionQueuePage` dan uji cetak memanggil `createKanbanLabelPng` dengan `settings.labelSize` pada mode thermal. Tidak ada perubahan tanda tangan fungsi.
- Backend `/printing/spool` tetap menerima body `{ printerId, pngBase64 }` dan membaca mode serta ukuran dari `AppSetting`.

## Testing

- Backend: validator menerima semua kombinasi baru dan menolak nilai di luar daftar; `paperSizeFor` menghasilkan hundredths inch yang benar untuk `58x80`, `100x130`, `110x140`, dan legacy.
- Frontend: helper menghasilkan PNG `58x80 = 900×1241`, `100x130 = 900×1170`, `110x140 = 900×1145`; ukuran mm sesuai string; `a4_cell` tidak berubah.
- Renderer: setelah penskalaan, isi di geser ke tengah kanvas agar sisi kiri dan kanan seimbang; probe browser mengukur batas isi tidak melewati kanvas untuk kombinasi tertinggi dan terpendek; QR tetap digambar dari canvas yang sama.
- UI: dua dropdown menghasilkan satu `labelSize`; mengubah lebar atau panjang memperbarui preview; nilai legacy `60x80` tetap tampil dan tidak berubah hanya karena halaman dibuka lalu disimpan.
- Regresi: backend dan frontend test, typecheck, build; verifikasi fisik uji cetak thermal tidak diklaim PASS tanpa printer thermal nyata.

## Risks

- Kombinasi ekstrem seperti `58x140` menghasilkan label sangat panjang; ini disengaja sebagai opsi, bukan rekomendasi.
- Driver printer thermal tertentu dapat menolak custom paper size meskipun nilai sudah benar. Perlu diuji pada printer yang dipilih nanti.
- Keterbacaan QR pada ukuran kecil belum dibuktikan dengan scanner fisik.

## Left to builder

- TDD: test gagal lebih dulu untuk validator backend, helper frontend, dan perilaku UI.
- Urutan implementasi: backend validator dan paper size, helper frontend, renderer scaling, UI dropdown, lalu verifikasi penuh.
- Perbarui laporan dengan tabel `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`.
- Jangan push, jangan merge, dan jangan menulis schema `public`.
