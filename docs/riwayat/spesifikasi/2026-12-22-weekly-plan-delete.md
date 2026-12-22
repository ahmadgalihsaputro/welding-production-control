# Hapus Permanen Draft Weekly Plan

## Tujuan

Admin dapat menghapus draft Weekly Plan secara permanen. Aksi Batalkan tetap tersedia untuk draft yang harus dipertahankan di History.

## Kondisi Saat Ini

Ikon tong sampah pada daftar hanya memanggil endpoint pembatalan. Backend mengubah status draft menjadi `cancelled` dan menyimpan event History. Belum ada endpoint hapus permanen.

## Cakupan

- Tambahkan aksi Hapus terpisah pada daftar, hanya untuk Admin dan draft.
- Konfirmasi tampilkan nomor rencana dan peringatan bahwa rencana serta History tidak dapat dipulihkan.
- Tambahkan endpoint backend Admin-only yang memvalidasi status di dalam transaksi.
- Hapus detail draft dan seluruh History terkait hanya jika tidak ada referensi produksi atau hubungan revisi yang membatasi.
- Tampilkan hasil berhasil/gagal dan muat ulang daftar setelah sukses.
- Pertahankan aksi Batalkan dan perilaku History saat ini.

## Bukan Tujuan

- Jangan hapus rencana berstatus approved, released, atau cancelled.
- Jangan mengubah endpoint pembatalan.
- Jangan mengubah data rencana yang sudah ada selama pengembangan.
- Jangan menambah migrasi skema jika relasi yang ada cukup untuk penghapusan transaksional.

## Pendekatan

1. **Tambah aksi Hapus permanen untuk draft saja — dipilih.** Menjaga aksi Batalkan dan memberi perilaku hapus yang jelas.
2. Ganti aksi Batalkan yang ada dengan Hapus. Ini menghilangkan opsi mempertahankan draft di History.
3. Izinkan penghapusan untuk semua status. Ini berisiko menghapus jejak rencana yang sudah disetujui atau dirilis.

## Rancangan

Frontend menambah tombol Hapus terpisah pada kolom aksi. Tombol memakai `Button` danger dan `useConfirmation` yang sudah ada. Dialog menyebut nomor WPP, mengingatkan bahwa data dan History akan hilang permanen, serta menawarkan Batalkan sebagai aksi aman.

Backend menyediakan endpoint DELETE khusus Admin. Endpoint mengunci rencana, memastikan status masih `draft`, lalu memeriksa referensi revisi dan produksi sebelum menghapus detail serta rencana dalam satu transaksi. Jika rencana terhubung ke data produksi atau revisi lain, backend menolak penghapusan tanpa mengubah data.

## Verifikasi

- Tes frontend memastikan tombol terpisah, batas Admin/draft, konfirmasi destruktif, dan aksi Batalkan tetap ada.
- Tes backend memakai transaksi tiruan untuk kasus draft aman, status berubah, referensi terlarang, serta rollback saat gagal.
- Jalankan tes, typecheck, dan build frontend/backend. Jangan jalankan tes yang mengubah database aktif.
