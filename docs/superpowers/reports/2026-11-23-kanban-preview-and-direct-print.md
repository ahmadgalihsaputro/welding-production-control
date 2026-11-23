# Laporan Verifikasi: Preview Kanban dan Cetak Langsung

Tanggal: 2026-11-23
Branch: `wpc-p1-p3-audit-fixes`
Ruangan kerja: worktree `034ceb/wpc-p1-p3-audit-fixes`
Status akhir: **DONE_WITH_CONCERNS** — seluruh test otomatis lulus, tetapi uji cetak fisik gagal karena dua cacat kode produksi.

## Ringkasan Eksekutif

Test backend 62/62 lulus, test frontend 16/16 lulus, typecheck dan build kedua paket lulus. Preview di `/settings/printing` dan `/master/kanban` memakai komponen yang sama, QR di kanan, logo di kanan atas. Tujuh dari delapan detail identik; field `Printer` berbeda.

Uji cetak langsung **gagal**. Browser berhasil mengirim PNG ke `POST /api/printing/spool`, tetapi backend menolak body karena batas Express JSON default 100 KB. PNG hasil render berukuran sekitar 164 KB (base64 ≈ 219 KB), sehingga backend mengembalikan HTTP 400 `request entity too large`. Tidak ada print job yang masuk antrean Windows, baik di `RICOH MP C4504`, `EPSON L360 Series`, maupun `Microsoft Print to PDF`. Karena spooler tidak pernah dipanggil, risiko PowerShell `-Command`/`Dispose()` dan keterbacaan hasil cetak fisik belum terverifikasi.

Cacat kedua: printer di luar daftar diizinkan mengembalikan HTTP 502, bukan 4xx yang disyaratkan. Tidak ada kertas maupun print job untuk printer tersebut.

## Lingkungan Uji

| Item | Nilai |
|---|---|
| Database | `postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit` |
| Password DB | `123456` (nilai di brief `postgres` ditolak oleh server: `Authentication failed`) |
| Backend | `PORT=4100`, `JWT_SECRET=wpc-audit-secret`, `CORS_ORIGIN=http://localhost:5273` |
| Frontend | `VITE_API_URL=http://localhost:4100/api`, Vite `--host 127.0.0.1 --port 5273` |
| Penyimpangan port | Port 4000 dan 5173 sudah dipakai proses milik sesi lain dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`. Proses tersebut tidak dihentikan. |
| Perbaikan data uji | Hanya schema `wpc_audit`: `operator.assy`, `operator.subassy`, `leader` diubah ke `shiftMode='rotating'`, `shiftBase=1`, `shiftAnchorDate=2026-11-23`. Tidak ada perubahan kode produksi. |
| Printer | `RICOH MP C4504` (WSD, `Normal`) dan `EPSON L360 Series` (USB002, `Normal`) |
| Edge | `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` |
| Playwright | `C:\Users\HP ENVY\AppData\Local\Temp\opencode\pw\node_modules\playwright-core` |

## Tabel Hasil Pengujian

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T1 | Test backend | `cd backend && npm test` | Semua test backend lulus | 62 test lulus, 0 gagal | `ℹ tests 62`, `ℹ pass 62`, `ℹ fail 0` | PASS |
| T2 | Test frontend | `cd frontend && npx --no-install tsx --test tests/*.test.ts` | Semua test frontend lulus | 16 test lulus, 0 gagal | `ℹ tests 16`, `ℹ pass 16`, `ℹ fail 0` | PASS |
| T3 | Typecheck/build backend | `cd backend && npm run typecheck && npm run build` | Lulus tanpa error | Exit code 0, tanpa output error | Log perintah; `EXITCODE=0` | PASS |
| T4 | Typecheck/build frontend | `cd frontend && npm run typecheck && npm run build` | Lulus tanpa error | Exit code 0; Vite build selesai 2,49 s | `✓ built in 2.49s`; `EXITCODE=0` | PASS |
| T5 | Siapkan lingkungan | Jalankan backend ke `wpc_audit`, jalankan Vite, cek printer | Server aktif, printer online | Backend `/api/health` → `{"status":"ok","service":"wpc-backend"}`; frontend HTTP 200; kedua printer `Normal` | Log backend/frontend; `Get-Printer` | PASS (dengan penyesuaian DB/port di atas) |
| T6 | Preview QR dan logo | Buka `/settings/printing` dan `/master/kanban` sebagai `admin`, ukur geometri `.kanban-label-preview` | QR di kanan, logo di kanan atas | QR `x=1392` vs detail `x=370..1376`; logo `x=1498, y=1010/599`, sejajar dengan header. Benar di kedua halaman | `docs/superpowers/reports/screenshots/01-settings-printing.png`, `02-master-kanban.png`; hasil `getBoundingClientRect` | PASS |
| T7 | Kesamaan detail preview | Bandingkan 8 teks detail pada kedua preview | Semua detail sama | 7 dari 8 sama. `Printer`: `"Default belum diatur"` (Settings) vs `"Printer default"` (Kanban) | `preview_compare` pada `wpc-playwright-result.json`; screenshot T6 | FAIL |
| T8 | Cetak fisik Assy → RICOH | Login `operator.assy`, area `Robot G · Assy`, buka `/production/assy-queue`, klik `Cetak Kanban`, pilih `RICOH MP C4504`, klik `Cetak label` | PNG masuk spooler dan kertas keluar di RICOH | Browser mengirim PNG 163.999 byte ke printer benar, tetapi backend menolak: `HTTP 400 {"message":"request entity too large"}`. `Get-PrintJob RICOH MP C4504` → 0 job | `backend.log`: `PayloadTooLargeError ... expected: 218874, length: 218874, limit: 102400`; `POST /api/printing/spool 400`; `wpc-printjobs.log` tanpa baris `JOB`; `03-assy-queue.png`, `04-assy-ready-to-print.png` | FAIL |
| T9 | Cetak fisik Sub_Assy → EPSON | Login `operator.subassy`, area `Robot G · Sub Assy`, buka `/production/queue`, klik `Cetak Kanban`, pilih `EPSON L360 Series`, klik `Cetak label` | PNG masuk spooler dan kertas keluar di EPSON | Browser mengirim PNG 164.121 byte ke printer benar, tetapi backend menolak dengan HTTP 400 yang sama. `Get-PrintJob EPSON L360 Series` → 0 job | `wpc-printjobs.log` tanpa baris `JOB`; `05-subassy-queue.png`, `06-subassy-ready-to-print.png` | FAIL |
| T10 | Printer di luar daftar | Request terautentikasi `POST /api/printing/spool` dengan `printer: "Microsoft Print to PDF"` | HTTP 4xx, tanpa kertas | HTTP 502 `{"message":"Gagal mencetak label: Printer is not allowed"}`. Tidak ada print job/kertas | `unlisted_printer_reject`; `small_png_unlisted_printer HTTP 502 ...`; `Get-PrintJob Microsoft Print to PDF` → 0 job | FAIL (status HTTP); PASS (tanpa kertas) |
| T11 | Izin di luar area | Login `operator.assy`, buka antrean Sub_Assy; uji izin juga tercakup `printAccess.test.ts` | Tidak ada tombol cetak; akses ditolak | `printButtons=0`; test izin backend 4/4 lulus | `out_of_area_assy_on_subassy`; `✔ operator may not print another area type` | PASS |
| T12 | Risiko PowerShell `-Command` + `Dispose()` | Amati eksekusi spooler Windows saat cetak fisik | `PrintDocument.Print()` benar-benar mengantri job meski `Dispose()` langsung dipanggil | **Tidak terverifikasi**: backend menolak request sebelum `spoolPngToPrinter()` dipanggil, sehingga PowerShell tidak pernah berjalan | `backend.log` tidak ada baris `POST /api/printing/spool 200`; `wpc-printjobs.log` tanpa `JOB` | BLOCKED |
| T13 | Risiko PNG font/logo dan QR canvas `display:none` | Periksa PNG hasil render di browser | PNG 900×1300, logo dan QR terbaca, QR tersembunyi tetap tergambar | PNG 900×1300; piksel non-putih logo 3.392, QR 90.041–93.110, header/detail terisi. QR tidak bisa didekode otomatis (`BarcodeDetector` tidak tersedia di Edge headless), keterbacaan fisik belum dibuktikan | `07-generated-label-assy.png`, `08-generated-label-subassy.png`; hasil `wpc-png-inspect.mjs` | PASS (render PNG); BLOCKED (keterbacaan fisik) |
| T14 | Hook `kanban-printable` tanpa style | Cari CSS `.kanban-printable` / `@media print` dan amati screenshot | Tidak ada efek merusak layout | Tidak ada aturan CSS untuk hook tersebut; layout preview normal di semua screenshot | `grep` pada `frontend/src/styles` → `No matches found`; screenshot T6, T8, T9 | PASS |

## Bukti Penting Mentah

```text
PayloadTooLargeError: request entity too large
  expected: 218874, length: 218874, limit: 102400, type: 'entity.too.large'
POST /api/printing/spool 400 11.947 ms - 38

large_png_allowed_printer HTTP 400 {"message":"request entity too large"}
small_png_unlisted_printer HTTP 502 {"message":"Gagal mencetak label: Printer is not allowed"}

Get-PrintJob -PrinterName 'RICOH MP C4504'     -> jobs=0
Get-PrintJob -PrinterName 'EPSON L360 Series'  -> jobs=0
Get-PrintJob -PrinterName 'Microsoft Print to PDF' -> jobs=0

wpc-printjobs.log:
MONITOR_START 2026-11-23T15:05:45.8500071+07:00
(tidak ada baris JOB hingga monitor dihentikan)
```

## Daftar Screenshot

- `docs/superpowers/reports/screenshots/01-settings-printing.png`
- `docs/superpowers/reports/screenshots/02-master-kanban.png`
- `docs/superpowers/reports/screenshots/03-assy-queue.png`
- `docs/superpowers/reports/screenshots/04-assy-ready-to-print.png`
- `docs/superpowers/reports/screenshots/05-subassy-queue.png`
- `docs/superpowers/reports/screenshots/06-subassy-ready-to-print.png`
- `docs/superpowers/reports/screenshots/07-generated-label-assy.png`
- `docs/superpowers/reports/screenshots/08-generated-label-subassy.png`

## Cacat yang Ditemukan

1. **Batas body Express 100 KB** — `POST /api/printing/spool` menolak PNG base64 ≈219 KB sebelum mencapai `spoolPngToPrinter`. Akibatnya tidak ada spool job dan tidak ada kertas. Perbaikan yang disarankan: naikkan batas JSON untuk endpoint spool atau kirim PNG dalam bentuk yang lebih ringan.
2. **Status HTTP printer di luar daftar** — `spoolPngToPrinter` melempar `Error('Printer is not allowed')`, lalu `routes/printing.ts` menerjemahkannya menjadi 502. Spesifikasi meminta 4xx. Perbaikan yang disarankan: bedakan error validasi/otorisasi printer dari error spooler.
3. **Field `Printer` pada preview tidak konsisten** — Settings menampilkan `Default belum diatur`, Kanban menampilkan `Printer default` untuk konfigurasi yang sama.

## Batasan Verifikasi

- Agent tidak dapat mengamati kertas secara langsung. Klaim hardware tidak dibuat; bukti yang tersedia ialah antrean print job Windows, yang kosong.
- Karena cacat T8/T9, jalur PowerShell dan keterbacaan label cetak fisik tidak dapat dibuktikan. Tidak ada perubahan kode produksi yang dilakukan pada task ini.
