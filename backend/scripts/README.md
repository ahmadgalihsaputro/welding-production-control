# Skrip pendukung backend

Skrip di sini terpisah dari layanan backend. Untuk perintah yang memang sudah disetujui, gunakan `backend/` sebagai folder kerja kecuali panduan skrip menyatakan lain.

| Folder | Isi |
|---|---|
| [`audit/`](audit/) | Pemeriksaan database, BOM, dan kaitan stok. |
| [`check/`](check/) | Pemeriksaan kalender dan pengaturan shift. |
| [`verify/`](verify/) | Pemeriksaan kaitan data dan hasil seed. |
| [`sql/`](sql/) | Query `SELECT` untuk kalender, sequence, shift, dan part. |
| [`excel/`](excel/) | Pembacaan workbook. |
| [`dev/`](dev/) | Peluncur PowerShell untuk pemeriksaan dan bootstrap tes database. |
| [`fix-data/`](fix-data/) | Skrip yang dapat mengubah isi database. |

Skrip baca saja tetap bisa tersambung ke database sesuai konfigurasi. Periksa target dan persetujuan sebelum menjalankan. Peluncur di `dev/` bukan bagian dari `npm test` unit.

Sebelas skrip yang gagal pemeriksaan tipe sudah masuk [arsip skrip lama](../../_archive/skrip-lama/README.md). `check_users.ts` dan `verify-stage4.ts` tetap berada langsung di `backend/`; pasangan pemindahannya belum memenuhi syarat kemiripan Git. Lihat [peta perpindahan file](../../docs/arsitektur/peta-perpindahan-file.md).
