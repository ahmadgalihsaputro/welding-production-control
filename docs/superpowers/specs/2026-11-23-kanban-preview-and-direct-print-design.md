# Kanban Preview and Direct Print Design

Tanggal: 2026-11-23

## Tujuan

Menyamakan preview label di Settings – Barcode & Printing dengan Preview Kanban di Kanban Configuration, menampilkan logo `aska_icon.png` di preview, dan membuat tombol cetak produksi mencetak langsung ke printer yang diizinkan tanpa dialog browser.

## Keputusan

1. Satu komponen React bersama dipakai oleh:
   - `frontend/src/pages/settings/PrintingPage.tsx`
   - `frontend/src/pages/master/KanbanConfigPage.tsx` (preview tersimpan)
   - `frontend/src/pages/production/ProductionQueuePage.tsx` (label hasil cetak)
2. Layout acuan: preview tersimpan di Kanban Configuration. QR di kanan, detail di kiri, logo di pojok kanan atas.
3. Logo sumber: `frontend/src/assets/aska_icon.png`. Tidak menyalin aset.
4. Cetak langsung memakai jembatan cetak lokal:
   - Browser merender label menjadi PNG.
   - Browser mengirim PNG dan nama printer ke backend.
   - Backend membatasi printer hanya `RICOH MP C4504` dan `EPSON L360 Series`.
   - Backend memanggil spooler Windows lewat PowerShell `System.Drawing.Printing.PrintDocument`.
   - Tidak ada `window.print()` lagi untuk alur cetak produksi.
5. Jembatan hanya berjalan jika backend berada di PC yang sama dengan printer. Jika backend di server lain, cetak gagal dengan pesan jelas.
6. Izin cetak produksi:
   - `leader` tetap diizinkan.
   - `operator_assy` diizinkan untuk area `Assy`.
   - `operator_sub_assy` diizinkan untuk area `Sub_Assy`.
   - `operator_both` diizinkan untuk area `Assy` atau `Sub_Assy`.
   - `admin` tetap tidak mencetak, sesuai aturan `canOperateQueue` di frontend.
7. Status online Device Management tidak termasuk perubahan ini. Feasibility heartbeat dibahas terpisah.

## Batasan

- Branch tetap `wpc-p1-p3-audit-fixes`. Tidak push, tidak merge.
- TDD wajib: test harus terlihat gagal sebelum kode produksi.
- Tidak menulis data ke schema `public`. Tidak ada perubahan DB dalam desain ini.
- Cetak uji fisik hanya ke `RICOH MP C4504` atau `EPSON L360 Series`.
- Komponen dan pola yang sudah ada dipakai kembali: `Badge`, `Button`, `Callout`, `QRCodeSVG`, API `api.post`.

## Risiko

- Nama printer harus sama persis dengan daftar Windows. Perubahan nama printer perlu update allowlist.
- Spooler Windows harus aktif di PC operator.
- Render PNG canvas memakai font sistem; hasil bisa sedikit berbeda antar PC.
- Tidak ada antrean cetak dunia nyata; beberapa klik berurutan bergantung pada spooler Windows.

## Selesai ketika

- Kedua preview memakai komponen yang sama dan menampilkan logo.
- Klik `Cetak label` mengirim PNG ke backend dan spooler menerima pekerjaan tanpa dialog browser.
- `operator_assy`, `operator_sub_assy`, dan `operator_both` lolos uji izin sesuai area.
- Test backend dan frontend lulus, typecheck dan build lulus.
- Uji cetak fisik dilakukan ke salah satu printer yang diizinkan dan dicatat dalam laporan bahasa Indonesia.
