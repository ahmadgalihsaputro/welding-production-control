# Konsistensi visual toast

## Tujuan

Samakan bahasa visual toast dengan dialog konfirmasi tanpa mengubah fungsi toast.

## Cakupan

- Terapkan gaya pada semua toast: success, error, warning, dan info.
- Selaraskan permukaan glass, radius, bayangan, tipografi, dan jarak dengan token dialog konfirmasi.
- Pertahankan posisi kanan atas, durasi bawaan 3 detik, tombol tutup, dan pengumuman aksesibilitas.
- Pertahankan warna dan ikon yang membedakan tingkat pesan.

## Bukan tujuan

- Jangan ubah teks atau alur pembatalan antrean.
- Jangan mengubah toast menjadi dialog.
- Jangan mengubah posisi, durasi, atau perilaku dismiss.

## Pendekatan

1. **Samakan komponen toast bersama — dipilih.** Semua toast konsisten; implementasi tetap satu komponen dan mempertahankan perilaku saat ini.
2. Ubah hanya toast error pembatalan. Ini menjaga toast lain, tetapi menciptakan gaya khusus yang tidak konsisten.
3. Ganti toast dengan dialog konfirmasi. Ini mengubah interaksi dan terlalu mengganggu untuk pesan hasil tindakan.

## Rancangan

Gunakan token permukaan dan bayangan dialog konfirmasi, lalu sesuaikan padding dan ukuran teks agar toast tetap ringkas. Pertahankan indikator warna tone, posisi kanan atas, dan auto-dismiss 3 detik. Tidak perlu dependensi atau perubahan logika.

## Verifikasi

Jalankan tes frontend, typecheck, dan build. Periksa tampilan toast pada tema terang dan gelap serta gerak tereduksi.
