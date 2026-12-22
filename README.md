# Welding Production Control (WPC)

WPC membantu tim welding merencanakan produksi dan membagi pekerjaan ke antrean operator. Operator memakai pemindaian QR/Kanban dan label cetak untuk menjalankan pekerjaan. Tim produksi dapat mencatat hasil, produk yang tidak sesuai, dan pergerakan stok, lalu melihatnya dalam laporan.

## Peta folder

| Folder | Isi |
|---|---|
| [`frontend/`](frontend/) | Halaman dan tampilan yang dibuka pengguna. |
| [`backend/`](backend/) | Layanan aplikasi, aturan produksi, skema database, dan tes. |
| [`docs/`](docs/) | Panduan, peta proyek, riwayat keputusan, dan bukti uji. |
| [`data/`](data/) | Workbook komposisi Robot G. |
| [`_archive/`](_archive/) | Aturan penyimpanan arsip dan daftar berkas yang menunggu keputusan. |

## Menjalankan aplikasi untuk pengembangan

Gunakan dua terminal setelah prasyarat di [panduan backend](backend/README.md) dan [panduan frontend](frontend/README.md) siap. Jalankan perintah berikut dari folder yang disebutkan.

| Folder | Perintah |
|---|---|
| `backend/` | `npm run dev` (belum diverifikasi saat dijalankan dalam penataan ini) |
| `frontend/` | `npm run dev` (belum diverifikasi saat dijalankan dalam penataan ini) |

Perintah tersebut terdaftar di `package.json` masing-masing. Untuk memeriksa perubahan lokal, gunakan `npm test`, `npm run typecheck`, dan `npm run build` di kedua folder.

## Bacaan berikutnya

- [Indeks dokumentasi](docs/README.md)
- [Kebutuhan produk](PRD.md)
- [Catatan progres](PROGRESS.md)
- [Pekerjaan berikutnya](NEXT-STEP.md)
