# Skrip lama

**Jangan dijalankan tanpa cadangan database dan tanpa membaca isinya. Belum dipastikan masih berfungsi.**

Pesan di bawah berasal dari pemeriksaan tipe sebelum pemindahan. Nama dan isi skrip dipertahankan. Skrip arsip tidak termasuk dalam gerbang pemeriksaan tipe `backend/scripts/`.

| Nama | Fungsi | Pesan error typecheck ringkas | Ada operasi tulis? | Catatan |
|---|---|---|---|---|
| `apply-fixes-remaining.ts` | Membuat data jadwal dan stok yang belum lengkap. | `TS18049`, `TS2881`: nilai `packaging` bisa kosong; ekspresi fallback tidak sesuai. | YA | Memanggil operasi `create`. |
| `apply-fixes.ts` | Membuat atau memperbarui stok, konfigurasi Kanban, dan jadwal. | `TS2339`, `TS2322`, `TS2561`, `TS18047`: field Prisma lama dan nilai nullable. | YA | Ada contoh eksekusi di laporan audit 4 Desember 2026; tidak ditemukan pemanggil aktif. |
| `apply-schedule.ts` | Membuat entri jadwal dari data part. | `TS18047`, `TS2881`: nilai `packaging` bisa `null`; ekspresi fallback tidak sesuai. | YA | Menulis ke `scheduleItem`. |
| `audit-final.ts` | Merangkum data part, BOM, Kanban, dan stok. | `TS2339`: field stok `minStock` dan `quantity` tidak tersedia. | TIDAK | Disebut sebagai hasil audit historis. |
| `check-db.mjs` | Membaca pengaturan aplikasi dan konfigurasi shift. | `TS2307`, `TS18046`: `@prisma/client` tidak teresolusi dan error bertipe `unknown`. | TIDAK | Berasal dari `tmp/`. |
| `check_all_data.ts` | Menghitung jumlah baris pada beberapa tabel. | `TS2339`: `prisma.stockLedger` tidak tersedia. | TIDAK | Impor layanan Prisma masih memakai jalur lama. |
| `check_data_raw.ts` | Memeriksa data melalui kueri SQL baca saja. | `TS18046`: error bertipe `unknown`. | TIDAK | Menggunakan `$queryRaw`. |
| `check_full.ts` | Menjalankan pemeriksaan database melalui kueri SQL baca saja. | `TS18046`: error bertipe `unknown`. | TIDAK | Menggunakan `$queryRaw`. |
| `check_schemas.ts` | Memeriksa skema dan tabel database. | `TS18046`: hasil kueri dan error bertipe `unknown`. | TIDAK | Menggunakan `$queryRaw`. |
| `read_excel_full.ts` | Membaca dan menampilkan isi workbook. | `TS18046`, `TS7006`: baris bertipe `unknown` dan parameter sel bertipe implisit `any`. | TIDAK | Membaca file Excel. |
| `verify-final.ts` | Memeriksa data master, jadwal, antrean, dan ledger. | `TS2339`: field `productionPartId` tidak tersedia. | TIDAK | Mengambil data melalui Prisma. |
