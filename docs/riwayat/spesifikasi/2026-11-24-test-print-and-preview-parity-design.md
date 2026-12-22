# Desain: Tombol Uji Cetak dan Kesamaan Preview–Cetak

Tanggal: 2026-11-24
Branch: `wpc-p1-p3-audit-fixes`
Status: menunggu persetujuan

## Maksud

Leader perlu mengatur ukuran label global, lalu membuktikan bahwa label yang terlihat di aplikasi sama dengan label yang keluar dari printer. Jika ukuran fisik belum pas, leader mengubah ukuran, menyimpan, lalu menguji lagi sampai pas.

Pengaturan bersifat global: nilai `labelSize` dan `copies` di `AppSetting` dipakai semua akun saat cetak produksi.

## Temuan yang mendasari desain

1. Belum ada tombol uji cetak. `frontend/src/pages/settings/PrintingPage.tsx` hanya memuat ulang, set default, hubungkan/putuskan, dan simpan.
2. Leader sudah boleh mengatur ukuran: `PUT /api/settings/printing` memakai `requireRole('admin', 'leader')`; menu `Barcode & Printing` juga `roles: ['leader', 'admin']`. Operator tidak bisa.
3. Leader sudah boleh mencetak: `GET /api/printing/printers` dan `POST /api/printing/spool` menerima `leader`. Admin tidak — sesuai aturan izin yang disetujui.
4. Preview dan PNG cetak memakai renderer berbeda. Preview = HTML/CSS + `QRCodeSVG`. Cetak = canvas 900×1300 + `QRCodeCanvas` (`kanbanLabelImage.ts`). Field, posisi, dan ukuran QR berbeda. Jadi perbandingan visual saat ini tidak bisa dijadikan bukti kesamaan.
5. `labelSize` tidak berpengaruh pada isi PNG. Backend menggambar PNG 900×1300 ke area kertas, sehingga rasio berbeda dari kertas.
6. Bug ukuran fisik: `PrintDocument` memakai margin default 100 hundredths-inch (1 inci) di setiap sisi, dan `printSpool.ts` menggambar ke `$e.MarginBounds`. Untuk kertas 60×80 mm (236×315 hundredths-inch), area gambar tinggal 36×115 hundredths-inch. Ini membuat cetak jauh lebih kecil dari ukuran kertas.

## Tujuan

- Tombol uji cetak di Settings – Barcode & Printing, hanya untuk leader.
- Preview di Settings dan Kanban Configuration menampilkan gambar PNG yang sama persis dengan yang dikirim ke printer.
- Rasio gambar mengikuti `labelSize`, sehingga tidak ada regangan.
- Cetak memakai seluruh area kertas tanpa margin default.
- Uji cetak memakai nilai yang sudah disimpan, bukan nilai form yang belum disimpan.

## Bukan tujuan

- Mengubah aturan izin cetak. Admin tetap tidak bisa mencetak.
- Menambah kolom atau endpoint pengaturan baru.
- Membuktikan keterbacaan QR oleh scanner fisik — itu tetap tindakan pengguna.
- Mengubah alur cetak produksi di antrean operator selain renderer label yang sama.

## Anti-tujuan

- Tombol uji yang memakai ukuran sementara, sehingga uji lolos tetapi cetak produksi tetap salah.
- Preview HTML yang hanya "mirip" dengan hasil cetak.

## Pendekatan yang dipertimbangkan

### A. Satu PNG untuk preview dan cetak, uji cetak leader-only (dipilih)

`KanbanLabelPreview` menghasilkan dan menampilkan PNG dari `createKanbanLabelPng`. Fungsi yang sama dipakai ProductionQueuePage saat mencetak. PNG dibuat dengan rasio sesuai `labelSize` yang tersimpan. Backend menghapus margin dan menggambar PNG ke seluruh halaman. Tombol uji cetak muncul hanya untuk leader, pada kartu printer, dan memakai `printerId` printer itu serta pengaturan tersimpan.

Kelebihan: preview benar-benar hasil cetak; tidak ada duplikasi layout; izin tidak berubah; ukuran fisik bisa diiterasi dengan Simpan → Uji.

Kekurangan: mengubah test source-text lama untuk preview; butuh satu sikap simpan sebelum tiap uji.

### B. Tambah tombol uji saja, preview dibiarkan

Paling kecil, tapi preview tetap berbeda dari cetak. Menolak maksud utama pengguna.

### C. Tombol uji untuk admin lewat endpoint khusus

Melanggar aturan izin yang sudah disetujui. Ditolak.

### D. Uji cetak mengirim `labelSize` sementara dari form

Uji bisa lolos sementara nilai tersimpan masih salah. Juga memperbesar kontrak API. Ditolak.

## Keputusan desain

1. **Renderer tunggal.** `KanbanLabelPreview` memakai `QRCodeCanvas` tersembunyi dan `createKanbanLabelPng`, lalu menampilkan hasilnya sebagai `<img>`. Markup HTML lama dihapus. Settings dan Kanban Configuration otomatis memakai PNG yang sama karena keduanya sudah memakai komponen bersama.
2. **Ukuran PNG mengikuti pengaturan.** `createKanbanLabelPng` menerima `labelSize`. Tinggi canvas dihitung dari rasio kertas dengan lebar tetap 900: `100x150 → 900×1350`, `80x100 → 900×1125`, `60x80 → 900×1200`. Posisi konten tetap; QR tetap kotak 380 px. Semua field masih muat pada tinggi terkecil 1125.
3. **Cetak full halaman.** `printSpool.ts` menyetel `DefaultPageSettings.Margins` ke `Margins(0,0,0,0)` dan menggambar ke `$e.PageBounds`, bukan `$e.MarginBounds`. `PaperSize` tetap hundredths-inch yang sudah benar.
4. **Uji memakai data tersimpan.** Tombol uji memanggil `POST /api/printing/spool` dengan `printerId` kartu tersebut. Backend tetap membaca `labelSize`/`copies` dari `AppSetting`. Alur iterasi: ubah ukuran → Simpan pengaturan → Uji cetak → ukur kertas → ulangi.
5. **Label uji.** Data contoh diambil dari konfigurasi Kanban yang sedang dipreview di halaman Settings, dengan `preview: true`. Operator dan shift kosong seperti di preview. Ini menjaga gambar uji identik dengan gambar preview.
6. **Batasi peran di UI.** Tombol uji hanya tampil bila peran sesi `leader`. Untuk `admin`, tampilkan catatan singkat bahwa uji cetak memakai akun leader. Backend tetap mempertahankan daftar peran yang sudah ada; tidak perlu endpoint baru.
7. **Status uji.** Setelah spool berhasil, tampilkan notifikasi nama printer Windows, ukuran kertas yang dipakai, dan jumlah salinan dari pengaturan tersimpan. Jangan menyebut "PASS" fisik.

## Dampak ke kode

- `frontend/src/components/ui/KanbanLabelPreview.tsx`: render PNG bersama, `QRCodeCanvas` tersembunyi, baca pengaturan cetak global.
- `frontend/src/lib/kanbanLabelImage.ts`: parameter `labelSize`, tinggi canvas mengikuti rasio, ekspor pemetaan ukuran.
- `frontend/src/pages/settings/PrintingPage.tsx`: tombol uji per printer, notifikasi, catatan untuk admin.
- `frontend/src/pages/master/KanbanConfigPage.tsx`: tidak berubah bila komponen bersama membaca pengaturan sendiri; kalau tidak, teruskan `labelSize`.
- `frontend/src/pages/production/ProductionQueuePage.tsx`: tetap memakai `createKanbanLabelPng`, sesuaikan argumen `labelSize`.
- `backend/src/lib/printSpool.ts`: margin nol dan `PageBounds`.
- Test: `frontend/tests/kanbanLabelPreview.test.ts`, `frontend/tests/directPrint.test.ts`, test baru untuk tombol uji dan rasio ukuran; `backend/tests/printSpool.test.ts` untuk skrip margin dan `PageBounds`.

## Cara kerja TDD

1. Tulis atau ubah test lebih dulu sampai gagal.
2. Implementasikan perubahan paling kecil sampai test lulus.
3. Jalankan backend test, frontend test, typecheck keduanya, dan build frontend.
4. Uji langsung dengan akun leader di server worktree port `5123`: simpan ukuran, uji cetak, ukur kertas dengan penggaris, hitung lembar.
5. Agent tidak mengklaim ukuran fisik PASS. Pengguna mengukur sendiri.

## Yang masih jadi keputusan pelaksana

- Nama dan letak pasti tombol mengikuti pola `device-card__foot` yang sudah ada.
- Teks notifikasi memakai pola `t('...', '...')` seperti halaman lain.
- Cara membaca pengaturan di komponen bersama mengikuti `settingsApi` yang sudah ada.

## Persetujuan

Desain ini perlu `SETUJU` sebelum rencana implementasi dibuat.
