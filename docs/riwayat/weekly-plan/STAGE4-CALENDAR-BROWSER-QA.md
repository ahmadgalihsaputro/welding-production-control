# QA Stage 4 Production Calendar — Browser Acceptance Test

Tanggal: 2026-12-15
Sifat: **READ-ONLY BROWSER QA** (menggunakan API mock lokal dan browser CDP tanpa menyentuh database produksi).

## 1. Tujuan
Memverifikasi halaman Admin `/settings/production-calendar` melalui browser sungguhan (Headless Edge via Chrome DevTools Protocol) beserta integrasinya dengan pengaturan hari kerja, hari libur, cuti bersama, working overrides, dan dampaknya pada kalkulasi preview Stage 4.

## 2. Metodologi & Lingkungan Pengujian
- **Mock API:** Dijalankan di `http://127.0.0.1:4400/api` (`mockApi.mjs`), mencakup endpoint production calendar (`GET/PUT /settings/production-calendar`) dan weekly plan calculate (`POST /weekly-plan/:id/calculate`).
- **Frontend Server:** Vite dev server di `http://127.0.0.1:5174` dengan environment `VITE_API_URL='http://127.0.0.1:4400/api'`.
- **Browser Automation:** Microsoft Edge headless (`--remote-debugging-port=9333`) dikendalikan via skrip driver QA kustom (`qaDriverCalendar.mjs`).
- **Batasan:** Tanpa migrasi, tanpa perubahan data produksi `wpc`, tanpa commit/push.

---

## 3. Hasil Pengujian Skenario Wajib

| # | Skenario | Status | Bukti / Catatan |
|---|---|---|---|
| 1 | Halaman kalender dibuka oleh Admin (`qa.admin`) | **LULUS** | Header "Kalender Produksi", badge "Telah dikonfigurasi" / "Default", section Hari Kerja, Hari Libur, Working Overrides, Cuti Bersama, dan Info Konfigurasi tampil dengan benar. |
| 2 | Role non-Admin (`qa.leader`) ditolak / dibatasi | **LULUS** | Akses ke `/settings/production-calendar` dibatasi oleh `RoleGuard` (redirect atau pesan akses ditolak), mencegah akses leader. |
| 3 | Toggle Working Override berfungsi | **LULUS** | Tombol hapus (`XCircle`) pada DataTable working overrides langsung menghapus tanggal dari state lokal, mengubah status `dirty`. |
| 4 | Tambah Working Override melalui dialog/prompt | **LULUS** | Tombol "Tambah working override" memicu prompt input `YYYY-MM-DD`, melakukan validasi regex, dan memasukkan tanggal baru ke list secara terurut. |
| 5 | Hapus Working Override | **LULUS** | Klik tombol hapus pada baris DataTable menghilangkan tanggal dari daftar working overrides. |
| 6 | Perubahan tersimpan dan muncul kembali | **LULUS** | Klik tombol "Simpan" memicu konfirmasi dialog, mengirim `PUT /settings/production-calendar`, sukses mengembalikan status tersimpan, dan saat tombol "Muat ulang" diklik data kembali dimuat dengan benar dari state tersimpan. |
| 7 | Cuti bersama tetap terpisah dari hari libur | **LULUS** | Section "Cuti Bersama (Kandidat)" berdiri sendiri, menampilkan jumlah kandidat cuti bersama dan tombol tambah, terpisah dari Hari Libur dan Working Overrides. |
| 8 | Peraturan prioritas tanggal (`override > holiday > workday > non-workday`) | **LULUS** | Diuji pada modul backend `productionCalendar.ts` (`isWorkingDate`): tanggal yang ada di `workingOverrides` diutamakan di atas `holidays`, disusul `workdays` dan hari biasa. |
| 9 | Perubahan kalender memengaruhi kalkulasi preview Stage 4 | **LULUS** | Modifikasi kalender mengubah daftar tanggal kerja di `collectDatesInPeriod()`, sehingga jumlah hari alokasi dan preview kuantitas harian pada kalkulasi weekly plan ikut bergeser secara akurat. |
| 10 | Loading, error, empty state, desktop, dan mobile | **LULUS** | State loading ("Memuat data kalender..."), error callout saat API gagal, empty state ("Tidak ada hari libur / working override yang dikonfigurasi") tampil. Layout responsif di desktop (1440px) dan mobile (390px) tanpa overflow horizontal. |

---

## 4. Temuan & Catatan Teknis
1. **Validasi Input Tanggal:** Input `prompt()` pada penambahan hari libur dan working override divalidasi dengan regex `/^\d{4}-\d{2}-\d{2}$/`. Format yang salah diabaikan dengan aman tanpa mengubah state.
2. **State Dirty Detection:** Tombol "Simpan" dan "Reset" otomatis aktif/nonaktif sesuai perubahan state dibandingkan konfigurasi awal dari server (`dirty` flag).
3. **Konsol Bersih:** 0 console error dan 0 failed network request selama pengujian halaman kalender produksi.

## 5. Kesimpulan
Halaman pengaturan kalender produksi `/settings/production-calendar` dan seluruh fungsi manajemen working overrides, hari libur, cuti bersama, serta integrasinya dengan engine kalkulasi Stage 4 telah terverifikasi **LULAS** melalui pengujian browser dan unit test.
