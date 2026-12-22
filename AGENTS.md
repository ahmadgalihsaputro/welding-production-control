# Panduan kerja WPC

Kerjakan perubahan di workspace utama. Jangan push atau merge tanpa persetujuan; aturan lokal WPC melarang push ke GitHub.

## Peta folder dan lokasi file baru

| File baru | Simpan di |
|---|---|
| Kode tampilan dan tes frontend | `frontend/src/` dan `frontend/tests/` |
| Kode layanan dan unit test backend | `backend/src/` dan `backend/tests/unit/` |
| Skema dan migrasi Prisma | `backend/prisma/` |
| Skrip audit, pemeriksaan, atau verifikasi | `backend/scripts/audit/`, `backend/scripts/check/`, atau `backend/scripts/verify/` |
| Skrip yang mengubah data | `backend/scripts/fix-data/` |
| Workbook dan artefak arsip | `data/` dan `_archive/` |
| Peta aplikasi dan bukti pengujian | `docs/arsitektur/` dan `docs/bukti-qa/` |
| Spesifikasi, rencana, serah terima, audit, dan laporan | `docs/riwayat/spesifikasi/`, `docs/riwayat/rencana/`, `docs/riwayat/serah-terima/`, `docs/riwayat/audit/`, dan `docs/riwayat/laporan/` |

Pakai lokasi riwayat di atas jika alat atau skill menyarankan `docs/superpowers/`. Jangan tambah file lepas di root; pakai folder sesuai fungsi. `PRD.md`, `PROGRESS.md`, dan `NEXT-STEP.md` tetap di root.

## Dilarang dipindah atau diubah

- Jangan pindahkan folder `backend/tests/` atau file `backend/tests/helpers/unitEnv.ts`.
- Jangan ubah skrip `test` di `backend/package.json`.
- Jangan baca atau commit file `.env`. Jangan commit dump database, log, atau nilai rahasia.
- Jangan jalankan skrip pengubah data tanpa izin. Tes database membutuhkan izin dan database uji terpisah; jangan mengarahkannya ke database `wpc`.

## Perintah verifikasi

Jalankan perintah dari folder aplikasinya, bukan root. Keputusan 7 berlaku setelah setiap commit:

| Folder | Perintah | Target |
|---|---|---|
| `backend/` | `npm test` | **434/434** tanpa override environment |
| `frontend/` | `npm test` | **391/391** tanpa override environment |
| `backend/` dan `frontend/` | `npm run typecheck`, `npm run build` | Keduanya lulus |

Setelah pemindahan file, periksa juga tautan Markdown dan daftar entri ignored. Saat memindahkan skrip backend, typecheck skrip terpisah dari build aplikasi. Hasil build harus tetap memiliki `dist/server.js` dan tidak boleh memiliki `dist/scripts/`.
