# Laporan Verifikasi: Preview Kanban dan Cetak Langsung

Tanggal: 2026-11-23, diperbarui 2026-11-24
Branch: `wpc-p1-p3-audit-fixes`
Ruangan kerja: worktree `034ceb/wpc-p1-p3-audit-fixes`
Status akhir: **DONE_WITH_CONCERNS** — kode, test, API live, dan preview browser worktree sudah lulus; ukuran kertas fisik, jumlah lembar fisik, dan keterbacaan QR belum dibuktikan dengan bukti fisik. Bagian cetak fisik lama (`3eebbac`) tetap menjadi bukti historis, bukan bukti kode HEAD saat ini.

## Ringkasan Eksekutif

Verifikasi lama memakai commit `3eebbac`: backend 63/63, frontend 16/16. Verifikasi HEAD saat ini: backend 79/79, frontend 20/20, typecheck backend dan frontend PASS, build frontend PASS. Preview di `/settings/printing`, `/master/kanban`, dan form Kanban Configuration memakai komponen yang sama, QR di kanan, logo di kanan atas. Bukti browser dari server worktree port `5273` tersedia di screenshot `09`, `10`, `11`.

Cacat lama sudah teratasi di kode: batas body Express 2mb dan pendaftaran handler PowerShell memakai `$doc.add_PrintPage({ ... })`. Allowlist printer hardcode sudah dihapus; printer kini harus terdaftar di `Device` dengan `windowsPrinterName` hasil auto-detect Windows.

Server yang dipakai pengguna di port 4000 dan 5173 berasal dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`, bukan worktree ini. Itu sebabnya browser masih menampilkan preview lama tanpa logo. Semua bukti cetak fisik di bawah berasal dari server lama dan tidak membuktikan perilaku HEAD saat ini. Untuk melihat perbaikan, jalankan backend dan frontend dari worktree ini dengan port cadangan 4100 dan 5273.

Uji cetak langsung **berhasil secara digital**. Kedua `POST /api/printing/spool` mengembalikan `HTTP 200 {"ok":true}` tanpa stderr PowerShell. `Get-PrintJob` merekam job nyata: RICOH job 117 (Spooling → Printing, Retained → selesai) dan EPSON job 118 (Spooling → Printing, Retained → selesai). Event `Microsoft-Windows-PrintService/Operational` ID 307 mencatat `Document 117 ... was printed on RICOH MP C4504 ... Pages printed: 1` dan `Document 118 ... was printed on EPSON L360 Series ... Pages printed: 1`. Tidak ada job di `Microsoft Print to PDF`.

Caveat: agent tidak dapat melihat kertas atau memindai QR fisik. Bukti yang ada ialah antrean Windows dan event spooler, bukan inspeksi lembar cetak. Tidak ada cacat kode baru pada run ini. Status DONE_WITH_CONCERNS dipertahankan karena keterbacaan fisik belum dibuktikan dan T7 tetap FAIL.

## Lingkungan Uji

| Item | Nilai |
|---|---|
| Database | `postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit` |
| Password DB | `123456` (nilai di brief `postgres` ditolak oleh server: `Authentication failed`) |
| Backend | `PORT=4100`, `JWT_SECRET=wpc-audit-secret`, `CORS_ORIGIN=http://localhost:5273` |
| Frontend | `VITE_API_URL=http://localhost:4100/api`, Vite `--host 127.0.0.1 --port 5273` |
| Penyimpangan port | Port 4000 dan 5173 sudah dipakai proses milik sesi lain dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`. Proses tersebut tidak dihentikan. |
| Perbaikan data uji | Hanya schema `wpc_audit`: `operator.assy`, `operator.subassy`, `leader` diubah ke `shiftMode='rotating'`, `shiftBase=1`, `shiftAnchorDate=2026-11-23`. Untuk run `3eebbac`, item antrean Assy segar dibuat: `cmwt011ke000110ftmom1rjfy`, `5220BA42`, 39 pcs, `waiting`, shift 1. Tidak ada perubahan kode produksi. |
| Printer | `RICOH MP C4504` (WSD, `Normal`) dan `EPSON L360 Series` (USB002, `Normal`) |
| Artefak verifikasi ulang | `wpc-backend-4100-rerun.log`, `wpc-frontend-5273-rerun.log`, `wpc-printjobs-3eebbac.log`, `wpc-playwright-result.json` (ditimpa dengan hasil segar) |
| Edge | `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` |
| Playwright | `C:\Users\HP ENVY\AppData\Local\Temp\opencode\pw\node_modules\playwright-core` |

## Tabel Hasil Pengujian

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T1 | Test backend | `cd backend && npm test` | Semua test backend lulus | 63 test lulus, 0 gagal (verifikasi ulang `d354159`) | `ℹ tests 63`, `ℹ pass 63`, `ℹ fail 0`, `ℹ duration_ms 505.1896` | PASS |
| T2 | Test frontend | `cd frontend && npx --no-install tsx --test tests/*.test.ts` | Semua test frontend lulus | 16 test lulus, 0 gagal | `ℹ tests 16`, `ℹ pass 16`, `ℹ fail 0` | PASS |
| T3 | Typecheck/build backend | `cd backend && npm run typecheck && npm run build` | Lulus tanpa error | Exit code 0, tanpa output error | Log perintah; `EXITCODE=0` | PASS |
| T4 | Typecheck/build frontend | `cd frontend && npm run typecheck && npm run build` | Lulus tanpa error | Exit code 0; Vite build selesai 2,59 s | `✓ 1688 modules transformed`, `✓ built in 2.59s`; `EXITCODE=0` | PASS |
| T5 | Siapkan lingkungan | Jalankan backend ke `wpc_audit`, jalankan Vite, cek printer | Server aktif, printer online | Backend `/api/health` → `{"status":"ok","service":"wpc-backend"}`; frontend HTTP 200; kedua printer `Normal` | Log backend/frontend; `Get-Printer` | PASS (dengan penyesuaian DB/port di atas) |
| T6 | Preview QR dan logo | Buka `/settings/printing` dan `/master/kanban` sebagai `admin`, ukur geometri `.kanban-label-preview` | QR di kanan, logo di kanan atas | QR `x=1392` vs detail `x=370..1376`; logo `x=1498, y=1010/599`, sejajar dengan header. Benar di kedua halaman | `docs/superpowers/reports/screenshots/01-settings-printing.png`, `02-master-kanban.png`; hasil `getBoundingClientRect` | PASS |
| T7 | Kesamaan detail preview | Bandingkan 8 teks detail pada kedua preview | Semua detail sama | 7 dari 8 sama. `Printer`: `"Default belum diatur"` (Settings) vs `"Printer default"` (Kanban) | `preview_compare` pada `wpc-playwright-result.json`; screenshot T6 | FAIL |
| T8 | Cetak fisik Assy → RICOH | Login `operator.assy`, area `Robot G · Assy`, buka `/production/assy-queue`, klik `Cetak Kanban`, pilih `RICOH MP C4504`, klik `Cetak label` | HTTP 200 dari `POST /api/printing/spool`, job nyata di RICOH, cetak selesai | `HTTP 200 {"ok":true}`, UI `Kanban 5220BA42 berhasil dikirim ke printer RICOH MP C4504.`, tanpa stderr PowerShell. `Get-PrintJob`: job 117, `Spooling` → `Normal` (180.666 byte) → `Printing, Retained`, lalu selesai. Event ID 307: `Document 117 ... was printed on RICOH MP C4504 ... Pages printed: 1`. Lembar kertas tidak dapat dilihat agent | `wpc-backend-4100-rerun.log`: `POST /api/printing/spool 200 1933.190 ms`; `wpc-playwright-result.json` `print_assy_ricoh.response={status:200,body:"{\"ok\":true}"}`; `wpc-printjobs-3eebbac.log` 16 baris `JOB ... printer=RICOH MP C4504 | id=117`; `Get-WinEvent` 307; `03-assy-queue.png`, `04-assy-ready-to-print.png` | PASS (spooler + event cetak); kertas tidak diamati |
| T9 | Cetak fisik Sub_Assy → EPSON | Login `operator.subassy`, area `Robot G · Sub Assy`, buka `/production/queue`, klik `Cetak Kanban`, pilih `EPSON L360 Series`, klik `Cetak label` | HTTP 200 dari `POST /api/printing/spool`, job nyata di EPSON, cetak selesai | `HTTP 200 {"ok":true}`, UI `Kanban 5220BA53 berhasil dikirim ke printer EPSON L360 Series.`, tanpa stderr PowerShell. PNG 164.411 byte. `Get-PrintJob`: job 118, `Spooling` → `Printing, Retained` (176.712 byte), lalu selesai. Event ID 307: `Document 118 ... was printed on EPSON L360 Series through port USB002 ... Pages printed: 1`. Lembar kertas tidak dapat dilihat agent | `wpc-backend-4100-rerun.log`: `POST /api/printing/spool 200 1057.219 ms`; `wpc-playwright-result.json` `print_subassy_epson.response={status:200,body:"{\"ok\":true}"}`; `wpc-printjobs-3eebbac.log` baris `JOB ... printer=EPSON L360 Series | id=118`; `Get-WinEvent` 307; `05-subassy-queue.png`, `06-subassy-ready-to-print.png` | PASS (spooler + event cetak); kertas tidak diamati |
| T10 | Printer di luar daftar | Request terautentikasi `POST /api/printing/spool` dengan `printer: "Microsoft Print to PDF"` | HTTP 4xx, tanpa kertas | `HTTP 400 {"message":"Printer tidak diizinkan"}`. Tidak ada print job/kertas | `wpc-playwright-result.json` `unlisted_printer_reject {status:400, body:"{\"message\":\"Printer tidak diizinkan\"}"}`; `wpc-backend-4100-rerun.log` `POST /api/printing/spool 400 4.522 ms - 37`; `Get-PrintJob Microsoft Print to PDF` → 0 job | PASS |
| T11 | Izin di luar area | Login `operator.assy`, buka antrean Sub_Assy; uji izin juga tercakup `printAccess.test.ts` | Tidak ada tombol cetak; akses ditolak | `printButtons=0`; test izin backend 4/4 lulus | `out_of_area_assy_on_subassy`; `✔ operator may not print another area type` | PASS |
| T12 | Risiko PowerShell `-Command` + `Dispose()` | Amati eksekusi spooler Windows saat cetak fisik | `PrintDocument.Print()` benar-benar mengantri job meski `Dispose()` langsung dipanggil | **Terkonfirmasi**: skrip dengan `$doc.add_PrintPage({ ... })` berjalan tanpa stderr. `$doc.Print()` mengantri job 117 dan 118; `$doc.Dispose()` langsung setelah `Print()` tidak mengganggu spooling maupun penyelesaian. Kedua job mencapai status `Printing, Retained`, lalu event 307 mencatat 1 halaman tercetak | `wpc-backend-4100-rerun.log`: dua baris `POST /api/printing/spool 200`, tanpa `Failed to spool label` / `stderr`; `wpc-printjobs-3eebbac.log`: transisi `JOB 117` dan `JOB 118`; `Get-WinEvent` ID 307 untuk kedua job | PASS |
| T13 | Risiko PNG font/logo dan QR canvas `display:none` | Periksa PNG hasil render di browser | PNG 900×1300, logo dan QR terbaca, QR tersembunyi tetap tergambar | PNG 900×1300; piksel non-putih logo 3.392, QR 90.041–93.110, header/detail terisi (inspeksi ulang pada run `3eebbac`). QR tidak bisa didekode otomatis (`BarcodeDetector` tidak tersedia di Edge headless). Event 307 membuktikan 1 halaman dicetak, tetapi isi lembar tidak dapat dilihat atau dipindai agent | `07-generated-label-assy.png`, `08-generated-label-subassy.png`; hasil `wpc-png-inspect.mjs` segar; `Get-WinEvent` ID 307 | PASS (render PNG); BLOCKED (keterbacaan fisik) |
| T14 | Hook `kanban-printable` tanpa style | Cari CSS `.kanban-printable` / `@media print` dan amati screenshot | Tidak ada efek merusak layout | Tidak ada aturan CSS untuk hook tersebut; layout preview normal di semua screenshot | `grep` pada `frontend/src/styles` → `No matches found`; screenshot T6, T8, T9 | PASS |

## Bukti Penting Mentah

```text
Verifikasi ulang setelah 3eebbac:

POST /api/printing/spool 200 1933.190 ms - 11
POST /api/printing/spool 400 4.562 ms - 37
POST /api/printing/spool 200 1057.219 ms - 11
(tidak ada baris Failed to spool label, tidak ada stderr PowerShell)

Browser (wpc-playwright-result.json):
print_assy_ricoh.response = {status:200, body:"{\"ok\":true}"}
print_subassy_epson.response = {status:200, body:"{\"ok\":true}"}
unlisted_printer_reject = {status:400, body:"{\"message\":\"Printer tidak diizinkan\"}"}

wpc-printjobs-3eebbac.log (ringkasan):
MONITOR_START 2026-11-23T15:23:55.2050720+07:00
JOB 2026-11-23T15:24:23.6392405+07:00 | printer=RICOH MP C4504 | id=117 | status=Spooling
JOB 2026-11-23T15:24:24.1469711+07:00 | printer=RICOH MP C4504 | id=117 | status=Normal | size=180666
JOB 2026-11-23T15:24:24.3891550+07:00 | printer=RICOH MP C4504 | id=117 | status=Printing, Retained
JOB 2026-11-23T15:24:33.8717878+07:00 | printer=EPSON L360 Series | id=118 | status=Spooling
JOB 2026-11-23T15:24:34.1039366+07:00 | printer=EPSON L360 Series | id=118 | status=Printing, Retained | size=176712

Get-WinEvent Microsoft-Windows-PrintService/Operational:
Id 307: Document 117, Print Document owned by HP ENVY on \\AAI-WELDING-FIT was printed on RICOH MP C4504 through port WSD-... Size in bytes: 180666. Pages printed: 1.
Id 307: Document 118, Print Document owned by HP ENVY on \\AAI-WELDING-FIT was printed on EPSON L360 Series through port USB002. Size in bytes: 176712. Pages printed: 1.
Id 800/801/805/842 juga hadir untuk job 118 (Spooling, Printing, Rendering, print processor Win32 0x0).

Get-PrintJob akhir:
RICOH MP C4504        -> jobs=0 (job 117 selesai)
EPSON L360 Series     -> jobs=0 (job 118 selesai)
Microsoft Print to PDF -> jobs=0
```

## Daftar Screenshot

Semua screenshot di bawah ditimpa dengan tangkapan segar dari verifikasi ulang `3eebbac`.

- `docs/superpowers/reports/screenshots/01-settings-printing.png`
- `docs/superpowers/reports/screenshots/02-master-kanban.png`
- `docs/superpowers/reports/screenshots/03-assy-queue.png`
- `docs/superpowers/reports/screenshots/04-assy-ready-to-print.png`
- `docs/superpowers/reports/screenshots/05-subassy-queue.png`
- `docs/superpowers/reports/screenshots/06-subassy-ready-to-print.png`
- `docs/superpowers/reports/screenshots/07-generated-label-assy.png`
- `docs/superpowers/reports/screenshots/08-generated-label-subassy.png`

Dari server worktree `5273` (2026-11-24):

- `docs/superpowers/reports/screenshots/09-worktree-settings-printing.png`
- `docs/superpowers/reports/screenshots/10-worktree-master-kanban.png`
- `docs/superpowers/reports/screenshots/11-worktree-kanban-form.png`

## Cacat yang Ditemukan

1. **Tidak ada cacat kode baru pada `3eebbac`** — pendaftaran `$doc.add_PrintPage({ ... })` berhasil; kedua spool request mengembalikan 200, job masuk antrean, dan event PrintService mencatat 1 halaman per job.
2. **Cacat lama sudah teratasi** — `d354159`: batas body Express 2mb dan printer di luar daftar → 400 `Printer tidak diizinkan` (T10 PASS). `3eebbac`: event `PrintPage` (T8, T9, T12 PASS).
3. **Perbedaan kosmetik yang sudah diketahui — field `Printer` pada preview** — Settings menampilkan `Default belum diatur`, Kanban menampilkan `Printer default` untuk konfigurasi yang sama. Status T7 tetap FAIL sesuai penilaian sebelumnya; tidak mengubah alur cetak.
4. **Catatan kosmetik tambahan** — detail label Sub_Assy menampilkan `RICOH MP C4504` walaupun target spool aktual `EPSON L360 Series`. Payload request sudah memakai nama EPSON yang benar.

## Batasan Verifikasi

- Agent tidak dapat melihat lembar kertas secara langsung. Bukti yang tersedia ialah `Get-PrintJob` dan event `Microsoft-Windows-PrintService/Operational` ID 307 (`Pages printed: 1`), bukan inspeksi visual kertas. Tidak ada klaim hardware berdasarkan pengamatan fisik langsung.
- `$doc.Dispose()` langsung setelah `Print()` tidak mengganggu spooling maupun penyelesaian job (T12 PASS), tetapi tidak ada pemeriksaan isi lembar hasil cetak.
- QR pada PNG tergambar (piksel non-putih terdeteksi), tetapi dekode otomatis tidak tersedia di Edge headless. Tidak ada bukti keterbacaan oleh scanner fisik.
- Tidak ada perubahan kode produksi yang dilakukan pada task ini. Perbaikan `d354159` dan `3eebbac` berasal dari controller dan sudah dikunci sebelum verifikasi ulang ini.

## Tambahan 2026-11-23 — Registrasi Printer, Auto-detect, Ukuran, dan Salinan

Rencana: `docs/superpowers/plans/2026-11-23-printer-registration-and-label-size.md`. Desain: `docs/superpowers/specs/2026-11-23-printer-registration-and-label-size-design.md`. Ledger: `.superpowers/sdd/2026-11-23-printer-registration-and-label-size/progress.md`.

Perubahan utama: `Device.windowsPrinterName` menyimpan nama printer Windows hasil `Get-Printer`; `GET /api/printing/windows-printers` hanya untuk `admin`/`leader`; `GET /api/printing/printers` untuk peran cetak; `POST /api/printing/spool` menerima `printerId`, bukan nama printer; `labelSize` dan `copies` dibaca dari `AppSetting` dan diterapkan ke `PaperSize` serta `PrinterSettings.Copies`. Daftar hardcode `ALLOWED_PRINTERS` dihapus. `dpi` dan `symbology` tetap tersimpan tanpa mengubah hasil cetak.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T15 | Auto-detect printer Windows | `cd backend && npx --no-install tsx --test tests/windowsPrinters.test.ts tests/printAccess.test.ts` | Nama printer terurai benar; endpoint dibatasi `admin`/`leader` | 7/7 lulus; parser menghasilkan `['RICOH MP C4504','EPSON L360 Series']`; stdout kosong → `[]` | Output `tsx --test`; baris `router.get('/windows-printers', requireRole('admin', 'leader'),` | PASS |
| T16 | Registrasi printer di Device | `cd frontend && ../backend/node_modules/.bin/tsx --test tests/printerRegistration.test.ts && npm run typecheck` | Form Device memuat dropdown nama printer Windows; tipe API tersedia | 2/2 lulus; typecheck lulus | Output `tsx --test`; `windowsPrinterName` di `schema.prisma`, `masterApi.ts`, `users.ts` | PASS |
| T17 | Validasi printer sebelum spool | `cd backend && npx --no-install tsx --test tests/printRegistration.test.ts` | Device bukan Printer, offline, tanpa nama, atau tidak ada → ditolak | 5/5 lulus; `requirePrintDevice` mengembalikan nama persis untuk device valid | Output `tsx --test`; `PrintDeviceNotAllowedError` → HTTP 400 | PASS |
| T18 | Ukuran dan salinan cetak | `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts tests/printSpool.test.ts` | `PaperSize` dan `Copies` mengikuti pengaturan; `copies` dijaga 1..10 | 6/6 lulus; `60x80` → `PaperSize('WPC Label', 236, 315)`, `copies: 2` → `Copies = 2`, `copies: 99` → `Copies = 10` | Output `tsx --test`; skrip PowerShell hasil fake runner | PASS (kode), BLOCKED (fisik) |
| T19 | Printer terdaftar untuk operator | Jalankan test frontend dan backend `printAccess` | Tidak ada daftar hardcode; operator bisa memuat printer terdaftar | Frontend 20/20 lulus; backend 6/6 lulus; `POST /spool` mengirim `printerId` | Output `tsx --test`; `GET /api/printing/printers` dengan peran cetak | PASS |
| T20 | Verifikasi penuh | Backend `tests/*.test.ts`, frontend `tests/*.test.ts`, typecheck, build | Semua lulus | Backend 79/79; frontend 20/20; typecheck backend/frontend PASS; Vite build PASS | Output perintah; `✓ built in 2.60s` | PASS |
| T21 | Migrasi database | `prisma db execute` dengan `DATABASE_URL=...?schema=wpc_audit`, lalu cek `information_schema` | Kolom hanya ada di `wpc_audit` | `Script executed successfully`; kueri mengembalikan `[{ table_schema: 'wpc_audit', column_name: 'windowsPrinterName' }]` | Output perintah; migration SQL tanpa `public` | PASS |
| T22 | Ukuran kertas dan jumlah salinan fisik | Cetak label dengan `labelSize` diubah dan `copies > 1`, lalu ukur kertas dan hitung lembar | Ukuran dan jumlah lembar sesuai pengaturan | Belum diuji ulang secara fisik pada kode HEAD | Tidak ada bukti baru | BLOCKED |
| T23 | Keterbacaan QR hasil cetak | Pindai QR pada lembar cetak dengan scanner fisik | QR terbaca | Belum ada pemindaian fisik; user sebelumnya mengonfirmasi kertas dan logo keluar | Konfirmasi user lama, bukan bukti agent | BLOCKED |
| T24 | Preview di browser | Buka `/settings/printing`, `/master/kanban`, dan form Kanban Configuration di server worktree `5273` | Logo dan QR tampil di semua preview, layout sama | Terverifikasi agent dengan Edge headless: 21 teks detail di Settings dan Kanban, QR di kanan di ketiga preview, `dialog` form terbuka dan preview tampil. Screenshot `09`, `10`, `11` tersimpan. Browser pengguna sendiri belum dikonfirmasi | `wpc-preview-result.json`: `sameDetailCount=true`, `qrRightOnSettings=true`, `qrRightOnKanban=true`, `qrRightOnForm=true`, `formPreview.visible=true` | PASS (browser agent); pengguna harus membuka `http://localhost:5273` |

### Verifikasi langsung 2026-11-24 pada kode HEAD

Backend worktree dijalankan dengan `DATABASE_URL=postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit`, `PORT=4100`, `JWT_SECRET=wpc-audit-secret`, `CORS_ORIGIN=http://localhost:5273`. Frontend worktree dijalankan dengan `VITE_API_URL=http://localhost:4100/api`, Vite `--host 127.0.0.1 --port 5273 --strictPort`. Skrip uji: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-verify-api.ps1` dan `wpc-verify-preview.cjs`.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T25 | Auto-detect printer Windows | `GET /api/printing/windows-printers` sebagai `admin` | Nama printer Windows terdeteksi otomatis | 7 nama: `EPSON L3210 Series`, `EPSON L360 Series`, `Microsoft Print to PDF`, `OneNote (Desktop)`, `RICOH IM C3000 [583879847079]`, `RICOH IM C3000 PCL 6`, `RICOH MP C4504` | Output skrip `DETECTED=...`; respons HTTP 200 | PASS |
| T26 | Registrasi printer bertipe `Printer` | `POST /api/users/devices` dengan `windowsPrinterName` hasil auto-detect, status `online`, lalu `GET /api/printing/printers` sebagai `operator.assy` | Printer terdaftar dan tampil untuk operator | `RICOH MP C4504` id `cmwu5sl2z0001jhdii96j42d8` dan `EPSON L360 Series` id `cmwu5sl390003jhdihpe8zs5j` dibuat; daftar operator berisi keduanya | Output `CREATED=...` dan `OPERATOR_PRINTERS=...` | PASS |
| T27 | Pengaturan ukuran dan salinan | `PUT /api/settings/printing` dengan `{ value: { labelSize: '60x80', copies: 2, symbology: 'qr', dpi: '203' } }` | Nilai tersimpan dan dibaca backend saat spool | `SETTINGS=label=60x80 copies=2`; readback PowerShell: `Copies=2 Paper=236x315 Valid=True` | Output skrip; perintah `Add-Type -AssemblyName System.Drawing` | PASS (kode) |
| T28 | Spool langsung ke printer terdaftar | `POST /api/printing/spool` dengan `printerId` RICOH dan PNG 163.999 byte sebagai `operator.assy` | HTTP 200, job nyata di Windows | `SPOOL_OK=True printer=RICOH MP C4504`; event `Microsoft-Windows-PrintService/Operational` ID 307: `Document 136 ... was printed on RICOH MP C4504 ... Size in bytes: 180710. Pages printed: 1` | Output skrip; `Get-WinEvent` 307 | PASS (spooler + event); kertas tidak diamati |
| T29 | Penolakan printer dan peran | `POST /api/printing/spool` dengan `printerId='not-a-device'` sebagai operator; request sama sebagai `admin` | Ditolak | Operator `400`; admin `403` | Output `INVALID_PRINTER=400`, `ADMIN_PRINT=403` | PASS |
| T30 | Preview browser worktree | Login `admin` di `http://localhost:5273`, buka Settings, Kanban, dan form Edit Kanban; ukur `.kanban-label-preview` | Satu layout, QR kanan, detail sama | Settings dan Kanban masing-masing 21 teks, `sameDetailCount=true`. QR di kanan di ketiga preview. Satu-satunya beda: `RICOH MP C4504` hanya di Settings (field `PRINTER` memakai printer default nyata), Kanban dan form memakai placeholder `Printer default` | `wpc-preview-result.json`; screenshot `09-worktree-settings-printing.png`, `10-worktree-master-kanban.png`, `11-worktree-kanban-form.png` | PASS layout; T7 tetap FAIL (kosmetik) |
| T31 | Ukuran dan salinan fisik | Ukur kertas hasil spool T28 dan hitung lembar | 60×80 mm, 2 lembar | Spooler melaporkan `Pages printed: 1`; agent tidak dapat mengukur kertas atau menghitung lembar fisik | `Get-WinEvent` 307; readback `Copies=2` belum membuktikan jumlah lembar | BLOCKED |

Catatan T30: perubahan nilai field `PRINTER` dari `Default belum diatur` menjadi `RICOH MP C4504` terjadi karena printer default kini terdaftar di DB uji. Kanban dan form tetap menampilkan `Printer default` karena konfigurasi contoh belum memilih printer. Ini perbedaan data, bukan perbedaan komponen atau layout.

### Verifikasi 2026-11-24 — uji cetak leader dan preview identik

Desain: `docs/superpowers/specs/2026-11-24-test-print-and-preview-parity-design.md`. Rencana: `docs/superpowers/plans/2026-11-24-test-print-and-preview-parity.md`. Ledger: `.superpowers/sdd/2026-11-24-test-print-and-preview-parity/progress.md`.

Perubahan kode: margin `PrintDocument` nol dan gambar ke `$e.PageBounds`; PNG label dibuat dengan rasio sesuai `labelSize`; `KanbanLabelPreview` kini menampilkan PNG yang sama dengan hasil spool; tombol "Uji cetak" hanya untuk leader dan memakai pengaturan tersimpan.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T32 | Verifikasi otomatis penuh | Backend `npm test`, `npm run typecheck`, `npm run build`; frontend `tsx --test tests/*.test.ts`, `npm run typecheck`, `npm run build` | Semua lulus | Backend 80/80, frontend 27/27 (25 sebelum perbaikan review + 2 test regresi), typecheck backend/frontend EXIT 0, build frontend EXIT 0 | Output perintah; `✓ built in 2.84s` | PASS |
| T33 | Rasio gambar label | Baca `naturalWidth`/`naturalHeight` PNG di browser dengan `labelSize=60x80` | 900 × 1200, rasio 0,75 | Settings leader, Settings admin, dan form Kanban Configuration semuanya 900 × 1200; rasio 0,75 | `wpc-parity-result.json`: `aspect.expected=0.75`, `aspect.settings=0.75`, `aspect.form=0.75` | PASS |
| T34 | Preview sama dengan hasil cetak | Bandingkan komponen preview di Settings dan form Kanban Configuration | Keduanya memakai PNG dari `createKanbanLabelPng` | `.kanban-label-preview__image` tampil di ketiga konteks; source test memaksa `createKanbanLabelPng`, `QRCodeCanvas`, `getPrintingSettings`, dan `value={data.payload}` | `frontend/tests/kanbanLabelPreview.test.ts`; screenshot `12`, `13`, `14` | PASS |
| T35 | Batasi tombol uji ke leader | Hitung tombol "Uji cetak" untuk `leader` dan `admin` | Leader punya tombol, admin tidak | Leader 2 tombol (satu per printer online); admin 0 tombol dan melihat catatan "Uji cetak memakai akun leader." | `wpc-parity-result.json`: `leaderTestButtons=2`, `adminTestButtons=0`, `adminNote=true`; screenshot `12`, `14` | PASS |
| T36 | Uji cetak langsung leader | Login `leader`, simpan `labelSize=60x80`/`copies=2`, klik "Uji cetak" pada `RICOH MP C4504` | HTTP 200 dan job Windows nyata | Event `Microsoft-Windows-PrintService/Operational` ID 307: `Document 140 ... was printed on RICOH MP C4504 ... Size in bytes: 167453. Pages printed: 1` | `Get-WinEvent` 307; `wpc-parity-result.json`: `settingValues={size:'60x80',copies:'2'}` | PASS (spooler + event); kertas tidak diamati |
| T37 | Penolakan printer offline dan admin | Set `EPSON L360 Series` offline di `wpc_audit`, spool sebagai leader; spool langsung sebagai admin | Ditolak | Offline `400`, admin `403`. Status device dikembalikan ke `online` | Output `OFFLINE_PRINTER=400`, `ADMIN_SPOOL=403`, `RESTORED=EPSON L360 Series` | PASS |
| T38 | Ukuran dan jumlah lembar fisik setelah perbaikan margin | Ukur kertas hasil T36 dan hitung lembar | 60 × 80 mm, 2 lembar | Agent tidak dapat mengukur kertas atau menghitung lembar fisik | `Get-WinEvent` 307 hanya melaporkan `Pages printed: 1` | BLOCKED |
| T39 | Keterbacaan QR pada label hasil uji | Pindai QR dengan scanner fisik | QR terbaca | Belum dipindai | Konfirmasi pengguna belum ada | BLOCKED |
| T40 | Spool produksi memakai ukuran tersimpan | Test source `ProductionQueuePage.tsx` memaksa `getPrintingSettings()` dan `createKanbanLabelPng(..., settings.labelSize)` | PNG produksi mengikuti rasio kertas global | Test baru gagal (RED), lalu lolos (GREEN) setelah spool membaca pengaturan. `GET /settings/printing` tanpa `requireRole`, aman untuk operator | `frontend/tests/directPrint.test.ts` | PASS |
| T41 | Preview mengikuti ukuran setelah Simpan | Leader ubah `80x100`, Simpan, baca `naturalHeight`; lalu kembalikan `60x80` | 900 × 1125, lalu kembali 900 × 1200 | `before=1200`, `afterSave80x100=1125`, `sizeAfterSave=80x100`, `restored=1200`, `sizeRestored=60x80` | `wpc-preview-refresh-result.json`; screenshot `15` | PASS |
| T42 | Uji cetak dengan ukuran baru | Klik "Uji cetak" saat `80x100` tersimpan | Notifikasi ukuran baru dan spool nyata | Notifikasi `80 × 100 mm`; event 307 `Document 141 ... printed on RICOH MP C4504 ... Size in bytes: 165853. Pages printed: 1` | `Get-WinEvent`; `wpc-preview-refresh-result.json` | PASS (spooler + event) |

Ruling: menu Kanban Configuration hanya `roles: ['admin']` (`frontend/src/data/navigation.ts:170`), sehingga screenshot form preview T34 diambil dengan akun `admin`, bukan `leader`. Leader tetap memakai tombol uji cetak di Settings. Biaya: pembuktian preview form tidak dilakukan dengan akun leader, tetapi komponennya sama dan pengaturan ukuran dibaca dari server yang sama.

Review akhir branch menemukan 1 bug dan 2 risiko. Bug: spool produksi `ProductionQueuePage.tsx:198` memakai rasio default `100x150`, jadi label operator tidak sama dengan preview saat ukuran global bukan default. Risiko: preview `KanbanLabelPreview` mengambil pengaturan sekali saat mount, sehingga tidak berubah setelah leader menekan Simpan. Keduanya diperbaiki dengan RED → GREEN: `ProductionQueuePage` membaca `getPrintingSettings()` saat spool; `KanbanLabelPreview` menerima prop `labelSize` opsional dan halaman Settings mengirim nilai tersimpan. Risiko ketiga, klaim T34, ditutup dengan T40–T42. Biaya: 2 test baru dan satu prop opsional; izin cetak tidak berubah. Spool produksi tidak diuji lagi lewat UI operator karena butuh mengubah antrean produksi nyata; pembuktiannya berupa test source dan verifikasi T33/T41.

Screenshot baru: `12-leader-settings-printing.png`, `13-admin-kanban-form.png`, `14-admin-settings-printing.png`, `15-leader-settings-after-refresh.png`. Hasil pengukuran DOM: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-parity-result.json` dan `wpc-preview-refresh-result.json`.

### Temuan review branch dan perbaikannya

- `backend/src/lib/printSpool.ts`: nilai `PaperSize` awal 10× terlalu besar. `3937` hundredths-inch sama dengan 39,37 in, bukan 100 mm. Nilai benar: `100x150 → 394 × 591`, `80x100 → 315 × 394`, `60x80 → 236 × 315`. Test `printingSettings.test.ts` dan `printSpool.test.ts` diubah lebih dulu (RED), lalu konstanta diperbaiki (GREEN).
- `backend/src/routes/users.ts`: `windowsPrinterName` menerima string kosong atau spasi. Schema kini memakai `z.string().trim().min(1).nullable().optional()`, jadi nama hasil auto-detect tersimpan bersih dan device kosong ditolak saat registrasi. Test baru `backend/tests/deviceRegistration.test.ts` membuktikan RED → GREEN.
- Setelah perbaikan: backend 79/79, frontend 20/20, typecheck dan build PASS. Bukti fisik tetap BLOCKED.

### Tindakan yang perlu dilakukan pengguna

Printer `RICOH MP C4504` dan `EPSON L360 Series` sudah terdaftar di `wpc_audit` dengan `windowsPrinterName` hasil auto-detect, status `online`. `labelSize=60x80` dan `copies=2` sudah tersimpan. Registrasi, pengaturan, dan spool sudah dijalankan agent. Tindakan pengguna dimulai dari langkah 1 di bawah.

1. Buka `http://localhost:5273`, bukan `http://localhost:5173`. Port `5173` masih memuat server lama dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control` dan menampilkan preview tanpa perbaikan.
2. Jika server worktree sudah berhenti, jalankan backend dari folder `backend` worktree ini:

   ```powershell
   $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit'
   $env:PORT='4100'
   $env:JWT_SECRET='wpc-audit-secret'
   $env:CORS_ORIGIN='http://localhost:5273'
   npm run dev
   ```

3. Di terminal lain, jalankan frontend dari folder `frontend` worktree ini:

   ```powershell
   $env:VITE_API_URL='http://localhost:4100/api'
   npm run dev -- --host 127.0.0.1 --port 5273 --strictPort
   ```

4. Login sebagai `admin`, buka Settings – Barcode & Printing, Kanban Configuration, dan form Edit Kanban. Periksa secara visual bahwa logo perusahaan ada di kanan atas dan QR di kanan. Agent tidak dapat melihat isi screenshot, jadi konfirmasi visual ini masih perlu.
5. Login sebagai `operator.assy`, buka antrean Assy, klik Cetak Kanban, pilih `RICOH MP C4504`, klik Cetak label.
6. Ukur kertas hasil cetak dengan penggaris: harus sekitar 60 mm × 80 mm. Hitung lembar yang keluar: harus 2 sesuai `copies=2`.
7. Pindai QR pada lembar cetak dengan scanner fisik. Laporkan hasil ukur, jumlah lembar, dan hasil pindai agar T22 dan T23 dapat ditutup. Jangan klaim PASS sebelum ketiga hal itu teramati.

## Koreksi A4 4 label — ujian sementara (2026-11-24)

Desain: `docs/superpowers/specs/2026-11-24-a4-four-up-labels-design.md`. Rencana: `docs/superpowers/plans/2026-11-24-a4-four-up-labels.md`. A4 4 label dipakai sebagai **ujian sementara**, bukan keputusan media cetak akhir. Mode thermal tetap tersedia melalui pengaturan.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T43 | Verifikasi otomatis penuh | Backend `npm test`, `npm run typecheck`, `npm run build`; frontend `tsx --test tests/*.test.ts`, `npm run typecheck`, `npm run build` | Semua lulus | Backend 83/83 PASS, frontend 34/34 PASS, typecheck backend/frontend EXIT 0, build backend/frontend EXIT 0 | Output perintah pada sesi worktree | PASS |
| T44 | Mode A4 tersimpan dan preview satu label | Login `leader`, buka Settings – Barcode & Printing, simpan `printMode=a4_4up`, `labelSize=60x80`, `copies=2`, baca geometri `.kanban-label-preview__image` | Satu label 105 × 148,5 mm, PNG 900 × 1273, tidak diregangkan | `mode=a4_4up`, `size=60x80`, `copies=2`; `naturalWidth=900`, `naturalHeight=1273`; gaya inline `105mm` × `148.5mm`; terhitung `396.844px` × `561.25px`; catatan "1 dari 4 label per lembar A4" | `wpc-a4-trial-result.json` `saved_a4_settings`, `a4_preview`; screenshot `16-leader-settings-a4-preview.png` | PASS |
| T45 | Uji cetak A4 melalui spool langsung | Klik "Uji cetak" pada `RICOH MP C4504` dengan mode A4 tersimpan | PNG A4 terkirim di bawah batas 2 MB, HTTP 200, notifikasi menyebut A4 dan 2 lembar, event cetak nyata | `postDataLength=526320`, PNG 394.698 byte; HTTP 200 `{"ok":true}`; notifikasi `RICOH MP C4504 · A4 · 4 label per lembar · 2 lembar`; event 307 `Document 147 ... Size in bytes: 411382. Pages printed: 1` | `wpc-a4-trial-result.json` `a4_test_print`; `Get-WinEvent` ID 307; screenshot `17-leader-a4-test-notice.png` | PASS (spooler, payload, event); ukuran fisik belum dibuktikan |
| T46 | Preview mode thermal | Simpan `printMode=thermal_single`, `labelSize=60x80`, baca geometri preview | Satu label 60 × 80 mm, PNG 900 × 1200 | `naturalWidth=900`, `naturalHeight=1200`; gaya inline `60mm` × `80mm`; catatan "1 label per lembar/potongan" | `wpc-a4-trial-result.json` `thermal_preview`; screenshot `18-leader-thermal-test-notice.png` | PASS |
| T47 | Uji cetak thermal di RICOH | Klik "Uji cetak" pada `RICOH MP C4504` dengan mode thermal tersimpan | HTTP 200, notifikasi 60 × 80 mm, event 307 | HTTP 200 dan PNG 150.753 byte terkirim. Notifikasi tidak tertangkap karena timer lama menghapusnya. Job 148 berstatus `Error, Printing, Restarted, Retained`, tidak ada event 307 untuk job itu | `wpc-a4-trial-result.json` `thermal_test_print`; `Get-PrintJob`; `Get-WinEvent` 800/801/842/805/802/307 | FAIL (driver/job thermal di RICOH); perbaikan notifikasi dilakukan terpisah, uji thermal tidak diulang agar tidak menambah job gagal |
| T48 | Notifikasi uji cetak | Periksa alur notifikasi setelah uji cetak | Notifikasi terbaru tidak dihapus timer lama | Timer dari "Simpan pengaturan" menghapus notifikasi uji cetak berikutnya. Diperbaiki dengan satu timer yang dibatalkan sebelum notifikasi baru. RED → GREEN: 34/34 PASS | `frontend/tests/testPrint.test.ts`; commit `a464419` | PASS (otomatis); tidak diuji ulang lewat klik fisik |
| T49 | Penolakan admin | Kirim `POST /api/printing/spool` memakai token `admin` dan `printerId` RICOH | 403 | `403 {"message":"You do not have permission to perform this action."}` | `wpc-a4-trial-result.json` `admin_reject` | PASS |
| T50 | Penolakan printer offline | Set `EPSON L360 Series` offline, spool sebagai leader, lalu pulihkan statusnya | 400 dan status kembali online | `400 {"message":"Printer tidak terdaftar atau tidak online"}`; status EPSON kembali `Online` | `wpc-a4-offline-result.json` `reject`, `afterRestore` | PASS |
| T51 | Ukuran fisik dan empat kanban per lembar A4 | Ukur kertas dari T45, hitung kanban per lembar, pindai QR | Satu A4 berisi 4 kanban 105 × 148,5 mm; QR terbaca | Pengguna melaporkan ukuran dan jumlah kanban sesuai. QR belum dipindai; pemeriksaan QR dipindah ke T55 | Laporan pengguna pada sesi ini | PASS untuk ukuran/jumlah; QR di T55 |

Catatan T47: job A4 `Document 147` berhasil menghasilkan event 307. Job thermal `148` gagal di driver RICOH setelah job A4. Ini belum dibuktikan sebagai bug kode; bisa berkaitan dengan `PaperSize` custom yang memang tidak didukung driver RICOH. Karena printer lapangan belum diputuskan, jangan menyimpulkan mode thermal siap dipakai di RICOH sampai diuji pada printer thermal nyata atau sampai pemilihan kertas thermal diperbaiki.

### Perbaikan tepi atas Epson L360 (2026-11-24)

Pengguna melaporkan 2 kanban baris atas tanpa logo dan tanpa `WPC · KANBAN` pada cetakan A4. Pemeriksaan payload membuktikan ke-4 kuadran PNG identik. Kalibrasi garis mendatar dipakai untuk memisahkan renderer dari printer.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T52 | Isolasi akar masalah | Kirim PNG kalibrasi 12 garis `BAND 00`–`BAND 11` lewat jalur spool yang sama ke RICOH dan Epson | Printer yang memotong teridentifikasi | RICOH: semua `BAND` keluar, kanban berlogo. Epson: lembar 1 mulai `BAND 01`, lembar 2 mulai `BAND 00`. Pengguna mengonfirmasi cetakan bermasalah berasal dari Epson | `a4-margin-calibration.png`, `a4-margin-calibration-epson.png`; event 307 `Document 150`/`151` | PASS |
| T53 | Ruang aman atas label | TDD: test gagal sebelum kode, lalu tambah `SAFE_TOP_PX = 160` dan `ctx.translate(0, SAFE_TOP_PX)` | Logo dan header bergeser dari tepi atas, ukuran sel tetap | RED → GREEN. Frontend 35/35 PASS, typecheck/build PASS. Probe browser: region logo lama `0`, region baru `3392` piksel di ke-4 kuadran, strip bawah `0`, ke-4 hash tetap identik | `frontend/tests/directPrint.test.ts`; `a4-sheet-safe-top.png`; `wpc-a4-logo-capture.json` | PASS |
| T54 | Cetak ulang fisik Epson | Uji cetak A4 `copies=2` ke `EPSON L360 Series` lewat tombol Uji cetak leader | Logo dan `WPC · KANBAN` ada di ke-4 kanban pada kedua lembar | HTTP 200, PNG `394133` byte, notifikasi `EPSON L360 Series · A4 · 4 label per lembar · 2 lembar`, event 307 `Document 152`. Pengguna mengonfirmasi "ada" untuk ke-4 kanban di kedua lembar | `wpc-epson-safetop-result.json`; `Get-WinEvent` ID 307; screenshot `20-leader-epson-safe-top.png` | PASS |
| T55 | Pemindaian QR fisik | Pindai QR pada kanban hasil cetak dengan scanner fisik | QR terbaca | Pengguna melaporkan QR terbaca pada 2026-11-24. Tidak ada citra scanner atau log perangkat yang dikirim, jadi ini laporan pengguna, bukan verifikasi agen | Laporan pengguna pada sesi ini | PASS (laporan pengguna) |

Ruang aman `160` px setara sekitar `18,7 mm` pada sel `105 × 148,5 mm`. Ukuran sel dan tata letak 2 × 2 tidak berubah. Risiko: batas potong Epson dapat berubah menurut posisi lembar dan printer lain; T54 hanya membuktikan satu sesi cetak.

Status akhir pengaturan di `wpc_audit`: `printMode=a4_4up`, `labelSize=60x80`, `copies=2`. `EPSON L360 Series` dikembalikan ke `online`. Tidak ada push dan tidak ada merge. Branch tetap `wpc-p1-p3-audit-fixes`.

### Opsi ukuran kertas thermal (2026-11-24)

Desain: `docs/superpowers/specs/2026-11-24-thermal-label-size-options-design.md`. Rencana: `docs/superpowers/plans/2026-11-24-thermal-label-size-options.md`. Dua dropdown membentuk satu `labelSize = WxH`. Opsi tampilan lebar `58/80/100/110` mm dan panjang `80/100/130/140` mm. Backend menerima kartesius lebar `58/60/80/100/110` mm dan panjang `80/100/130/140/150` mm agar `60x80` dan `100x150` lama tetap terbaca.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T56 | Verifikasi otomatis penuh | Backend `npm test`, `npm run typecheck`, `npm run build`; frontend `tsx --test tests/*.test.ts`, `npm run typecheck`, `npm run build` | Semua lulus | Backend 85/85 PASS, frontend 38/38 PASS; typecheck dan build backend/frontend EXIT 0 | `wpc-backend-verify.log`, `wpc-frontend-verify.log`, `wpc-backend-build.log`, `wpc-frontend-build.log` | PASS |
| T57 | Validasi ukuran backend | Jalankan `backend/tests/printingSettings.test.ts` dan `backend/tests/printSpool.test.ts`; uji ukuran kartesius, legacy, dan `PaperSize` | Ukuran valid diterima, ukuran invalid ditolak, `PaperSize` sesuai mm | RED: `'100x150' !== '58x80'` dan `undefined` vs `{ width: 228, height: 315 }`. GREEN: 85/85 PASS. `60x80` dan `100x150` tetap diterima | Commit `a331420`; `backend/tests/printingSettings.test.ts`; `backend/tests/printSpool.test.ts` | PASS |
| T58 | Dua dropdown dan geometri preview | Login `leader`, buka `/settings/printing`, pilih mode thermal, simpan `110x80`, lalu `58x80`; baca API dan `.kanban-label-preview__image` | API menyimpan `labelSize` pilihan; preview `900×655` pada `110mm × 80mm`, lalu `900×1241` pada `58mm × 80mm` | API `labelSize=110x80`, preview `naturalWidth=900`, `naturalHeight=655`, gaya `110mm × 80mm`. API `labelSize=58x80`, preview `900×1241`, gaya `58mm × 80mm`. `60x80` menghasilkan `900×1200` | `wpc-thermal-size-probe-result.json`; screenshot `21-leader-thermal-size-options.png` | PASS |
| T59 | Skala konten kertas pendek dan A4 tak berubah | TDD: test skala gagal sebelum kode, lalu tambah `BOTTOM_SAFE_PX=40`, `CONTENT_BOTTOM_PX=830`, `Math.min(1, ...)`, `ctx.scale(scale, scale)`. Setelah probe, kembalikan `a4_4up`, `60x80`, `2` | Kertas pendek diskalakan; A4 tetap `105 × 148,5 mm` dan PNG `900×1273` | RED → GREEN. Geometri A4 setelah pemulihan: `900×1273`, gaya `105mm × 148.5mm`. API akhir `printMode=a4_4up`, `labelSize=60x80`, `copies=2` | Commit `b341e71`; `frontend/tests/directPrint.test.ts`; `wpc-thermal-size-probe-result.json` `final`, `finalApi` | PASS |
| T60 | Cetak thermal fisik dan QR | Kirim uji cetak ke printer thermal lapangan, lalu pindai QR hasil cetak dengan scanner fisik | HTTP 200, event 307, QR terbaca pada kertas thermal yang dipilih | Printer thermal belum terpasang di Windows pada 2026-11-24. Daftar printer Windows hanya RICOH, EPSON, OneNote, dan PDF. Belum ada uji cetak thermal fisik dan belum ada pemindaian QR thermal | Pengguna melaporkan printer thermal belum terpasang; T55 sudah ditutup berdasarkan laporan pengguna | BLOCKED |

Nama printer thermal lapangan, ukuran akhir media, teks perusahaan `PT. Auto Aska Indonesia`, ukuran QR, tata letak, ukuran font, dan jenis font belum disetujui. Geometri T58 dibuktikan dari PNG dan gaya CSS preview, bukan dari penggaris fisik. T60 tetap BLOCKED sampai ada printer thermal dan hasil pemindaian nyata.

### Tindakan pengguna berikutnya, satu per satu

1. Pasang printer thermal di Windows. Setelah terdeteksi, laporkan nama printer Windows persisnya dan ukuran label yang dipakai, lalu lakukan uji cetak thermal fisik untuk menutup T60.
2. Setelah hasil fisik tersedia, setujui teks perusahaan, ukuran QR, tata letak, ukuran font, jenis font, dan media akhir. A4 4 label tetap ujian sementara.

### Tanggapan review branch (2026-11-24)

Review fresh-context menemukan satu Critical dan empat Important. Critical dan Important diperbaiki. Dua Minor tidak diubah sesuai batas scoped: `backend/.env.example` masih memakai contoh `schema=public`, dan status fisik T51 tetap dibaca sebagai laporan pengguna, bukan bukti agen.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T61 | Rate limit login | TDD: test gagal karena `loginRateLimitKey` belum ada, lalu kunci limiter per IP. Uji rotasi identifier | Identifier berbeda pada IP sama memakai satu bucket; IP lain terpisah | RED: `does not provide an export named 'loginRateLimitKey'`. GREEN: 6/6 PASS pada `securityConfig.test.ts`; backend penuh 86/86 PASS | Commit `0a981f5`; `backend/tests/securityConfig.test.ts` | PASS |
| T62 | Preview mengikuti perubahan belum disimpan | Probe login `leader`, ubah mode thermal, lebar `110`, panjang `80` tanpa Save; baca geometri preview dan API | Preview `900×655`, gaya `110mm × 80mm`; API masih menyimpan nilai lama | RED: preview tetap `900×1273`, `105mm × 148.5mm`, timeout. GREEN: preview `900×655`, `110mm × 80mm`; API `a4_4up`/`60x80` sebelum Save | `wpc-pending-preview-probe-result.json`; screenshot `22-leader-pending-preview.png`; commit `0430290` | PASS |
| T63 | Konten label pendek terpusat | Probe batas piksel non-putih pada PNG `110x80`; uji `centerOffsetPx` untuk skala `1` dan `455/830` | Margin kiri dan kanan seimbang; A4 tidak bergeser | RED: margin `21`/`429`. GREEN: margin `225`/`225`; offset A4 `0`, offset `110x80` `203.3132530120482` | `wpc-short-label-bounds-probe-result.json`; screenshot `23-leader-centered-short-label.png`; commit `092a691`, `07a9d6b` | PASS |
| T64 | Verifikasi test gap dan regresi | Tambah test perilaku `loginRateLimitKey`, `composeLabelSize`, `centerOffsetPx`; jalankan backend `npm test`, `npm run typecheck`, `npm run build`; frontend `tsx --test tests/*.test.ts`, `npm run typecheck`, `npm run build` | Semua lulus tanpa test source-only baru untuk perilaku inti | Backend 86/86 PASS, frontend 40/40 PASS, typecheck dan build EXIT 0; `git diff --check` bersih | `wpc-backend-verify.log`, `wpc-frontend-verify.log`, log build backend/frontend | PASS |

T61–T64 tidak mengubah kontrak spool, izin cetak, mode A4, atau ukuran sel A4. T55 ditutup 2026-11-24 berdasarkan laporan pengguna bahwa QR terbaca. T60 tetap BLOCKED sampai printer thermal diputuskan dan hasil cetak fisik diuji. Branch tetap `wpc-p1-p3-audit-fixes`; tidak ada push dan tidak ada merge.

### Review branch kedua (2026-11-24)

Reviewer konteks segar menemukan 0 Critical, 5 Important, 1 Minor, dan 1 pertanyaan. Tiga Important valid diperbaiki dengan RED→GREEN. Dua Important ditolak setelah verifikasi kode. Minor dan pertanyaan domain tidak diubah sesuai batas scope.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T65 | Kapasitas shift | TDD: test kapasitas dengan `maxOvertimeMinutes = 60` untuk jalur `workHours` dan jalur rentang waktu | Kapasitas akhir `540` menit pada kedua jalur (`480 + 60`) | RED: `480 !== 540` pada dua test. GREEN: 11/11 PASS; backend penuh 89/89 PASS | Commit `4b07420`; `backend/tests/allocation.test.ts` | PASS |
| T66 | Limiter spool | TDD: test `printRateLimitKey` untuk user sama di IP berbeda, user berbeda, dan anonymous; test pendaftaran `printLimiter` pada `/spool` | User sama satu bucket, user lain terpisah; `/spool` memakai limiter | RED: `does not provide an export named 'printRateLimitKey'` dan assertion route gagal. GREEN: 13/13 PASS pada dua file, backend penuh 89/89 PASS | Commit `5cfdc42`; `backend/tests/securityConfig.test.ts`, `backend/tests/printAccess.test.ts` | PASS |
| T67 | Mapping shift frontend | TDD: nama shift diubah menjadi `Pagi`/`Malam`; uji `getShiftNumberAt`, `getProductionDateForShift`, dan urutan eksplisit | Fallback urutan seperti backend; shift malam tetap tanggal produksi sebelumnya | RED: `undefined !== 1` dan `undefined !== 2`. GREEN: 4/4 PASS; frontend penuh 42/42 PASS | Commit `1be4476`; `frontend/tests/shiftConfig.test.ts` | PASS |
| T68 | Verifikasi temuan ditolak | Baca `auth.ts`, `queueAccess.ts`, `server.ts`, dan `rateLimit.ts`; cocokkan dengan perilaku izin dan binding | Tidak ada pekerjaan jika temuan tidak cocok dengan kode | `partNumbers: []` berarti semua part, jadi merge workAreas melebarkan izin. Backend listen `127.0.0.1` saja, jadi kunci login per-IP memang disengaja | `backend/src/lib/queueAccess.ts:24`, `backend/src/server.ts:5` | INFO |
| T69 | Scope review kedua | Catat Minor dan keputusan domain pengguna | Tidak ada perubahan di luar Important yang valid | Default `printMode` di `printSpool.ts` tetap `thermal_single`; route selalu mengirim nilai settings. Item Sub_Assy AUTO tanpa `barcodePayload` dinyatakan disengaja oleh pengguna, agar scan fisik boleh membuat item baru | Review kedua; jawaban pengguna pada sesi ini | INFO |
| T70 | Verifikasi akhir | Jalankan backend `npm test`, `npm run typecheck`, `npm run build`; frontend `tsx --test tests/*.test.ts`, `npm run typecheck`, `npm run build`; `git diff --check` | Semua lulus | Backend 89/89 PASS, frontend 42/42 PASS, typecheck dan build EXIT 0 keduanya, `git diff --check` bersih | `wpc-backend-verify2.log`, `wpc-frontend-verify2.log`, log build backend/frontend | PASS |
| T71 | Limiter spool langsung | Login `operator.assy`, kirim 11 request `/spool` dengan body `{}` ke backend `http://localhost:4100` yang sudah `tsx watch` memuat perubahan | 10 request pertama ditolak validasi, request ke-11 `429` | Status berurutan `422,422,422,422,422,422,422,422,422,422,429`; log backend menunjukkan restart otomatis setelah perubahan `printing.ts` | `wpc-backend-4100.log`; probe PowerShell pada sesi ini | PASS |

T65–T71 tidak mengubah kontrak spool, izin cetak, ukuran sel A4, atau status T60. T60 tetap BLOCKED karena printer thermal belum terpasang. Branch tetap `wpc-p1-p3-audit-fixes`; tidak ada push dan tidak ada merge.

### Redesain label Kanban (2026-11-26)

Isi label sekarang: operator, jam print, line, item, quantity, store location, shift. Logo dan teks `WPC` di kiri, QR di kanan. Preview satu label, tanpa kertas kosong. Detail implementasi ada di `docs/superpowers/specs/2026-11-26-kanban-label-redesign.md` dan `docs/superpowers/plans/2026-11-26-kanban-label-redesign.md`.

| ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status |
|---|---|---|---|---|---|---|
| T72 | Default tata letak | TDD: assertion default baru backend dan frontend gagal, lalu implementasi | `qrX 640`, `qrY 60`, `qrSize 200`; field lain tetap | RED 3 test, GREEN; backend 94/94, frontend 59/59 saat task selesai | Commit `603b95e`; `task-1-report.md` | PASS |
| T73 | Renderer label baru | TDD: assertion struktur label baru gagal, lalu implementasi | Logo kiri, `WPC`, QR kanan, grid 6 field, jam `--:--` saat kosong | RED 25/28, GREEN 28/28; backend 94/94, frontend 60/60 | Commit `2346255`; `task-2-report.md` | PASS |
| T74 | Preview ringkas | TDD: assertion CSS dan wiring operator/jam gagal, lalu implementasi | Satu label, `max-width 280px`, tanpa area kertas; operator dan jam terisi | RED 29/33, GREEN 33/33; backend 94/94, frontend 65/65 | Commit `4913c6a`; `task-3-report.md` | PASS |
| T75 | Perbaikan hasil review | Review branch menemukan 2 Important: layout tersimpan tidak di-clamp dan uji cetak beda dari preview. Perbaikan plus migrasi layout lama | Layout tersimpan tetap dibatasi; uji cetak diblokir saat ada perubahan belum disimpan; layout default lama otomatis bermigrasi | Backend 97/97 PASS; frontend 68/68 PASS; typecheck dan build PASS; `git diff --check` bersih | Commit `80a963d`, `2580aaf`, `aae2ff1`, `ac86ead`, `c5c2f90`, `461aa94` | PASS |
| T76 | Verifikasi manual desain baru | Login `admin` atau `leader`, buka `Pengaturan > Printing`, periksa preview, geser QR, ubah ukuran, simpan, muat ulang, lalu cek operator tidak melihat editor | Satu kanban tampil tanpa kertas kosong; QR kiri/kanan sesuai desain; perubahan tersimpan setelah reload | Belum dijalankan; menunggu konfirmasi pengguna | Server uji `http://127.0.0.1:5273`; hasil belum ada | PENDING |
| T77 | Verifikasi cetak fisik desain baru | Leader menyimpan layout, lalu uji cetak ke EPSON L360; periksa kertas, jumlah label, dan keterbacaan QR | Sesuai pengaturan tersimpan; QR terbaca scanner | Belum dijalankan; tidak ada bukti fisik | Belum ada | BLOCKED |

| T78 | Sejajarkan pasangan detail | Pengguna melaporkan `Operator` dan `Shift` tidak sejajar. Probe PNG preview lewat Edge headless: hitung band piksel gelap pada kolom kiri dan kanan | Label kiri-kanan punya baseline sama pada tiap baris | RED: `does not provide an export named 'cellRowY'`. GREEN 8/8. Sebelum: `OPERATOR` y≈465, `SHIFT` y≈539. Sesudah: kedua kolom `465–479`, `539–553`, `613–627`; nilai juga sejajar | Commit `27bd789`; `wpc-preview-probe.png`; `wpc-preview-probe.mjs` | PASS |

| T79 | Jarak jam print | Pengguna melaporkan jam terlalu jauh dari keterangan lain. Probe piksel PNG preview sebelum dan sesudah perubahan | Jam berada satu baris di bawah nilai detail terakhir | RED: `does not provide an export named 'detailFooterY'`. GREEN 9/9. Sebelum: nilai terakhir `647–668`, jam `970–989`. Sesudah: nilai terakhir `647–674`, jam `723–742` | Commit `f1c1b3f`; `wpc-preview-probe.png`; `wpc-preview-probe.mjs` | PASS |

| T80 | Spasi tombol printer | Pengguna melaporkan tombol `Putuskan koneksi` dan `Uji cetak` menempel. Probe DOM Edge headless mengukur `gap` antar tombol | Kedua tombol terpisah spasi | RED: assertion wrapper gagal. GREEN 9/9. Sebelum: `gap: 0`. Sesudah: `gap: 8` px | Commit `6d1bf3c`; `wpc-preview-probe.mjs` | PASS |

| T81 | Sejajarkan tombol antar kartu printer | Pengguna melaporkan tombol EPSON dan RICOH tidak sejajar. Probe DOM Edge headless pada viewport 1440 px mengukur posisi tiap kartu | Tombol pada kedua kartu punya top yang sama | RED: assertion flex baseline gagal. GREEN 10/10. Sebelum: RICOH foot 44 px vs EPSON 33 px, tombol first top `700` vs `711`. Sesudah: keduanya `711`, `actions` top `701` | Commit `1e04051`; `wpc-preview-probe.mjs` | PASS |

| T82 | Terapkan ke database utama | Pengguna memilih schema `public` di DB `wpc` dan seluruh isi pengaturan printing. Backup nilai lama, jalankan `prisma migrate deploy`, salin `AppSetting.printing` dari `wpc_audit` | Migrasi `20261123120000_device_windows_printer_name` aktif; nilai printing produksi sama persis dengan nilai uji | 19 migrasi aktif, kolom `Device.windowsPrinterName` ada. Nilai sebelum `100x150/code128`, sesudah `80x80/qr`, `printMode a4_4up`, `labelLayout {qrX 640, qrY 60, qrSize 200, fontFamily monospace, fontSize 28, letterSpacing 0, lineSpacing 74}`. `identical: true` | Backup `wpc-public-printing-backup.json`; skrip `wpc-public-probe.mjs`, `wpc-public-apply.mjs` | PASS |

| T83 | Terapkan kode ke aplikasi utama | Pengguna meminta perbaikan dipakai. Workspace utama bersih di `21d9182`; fast-forward lokal ke `4d9cca5`, install dependency yang kurang, regenerate Prisma Client, jalankan backend `4000` dan frontend `5173` | Aplikasi `5173` memakai kode dan konfigurasi produksi; test masih hijau | Backend 97/97, frontend 72/72, typecheck dan build PASS. Login `5173` 200, 30 part (schema `public`), `printing` identik dengan uji, sumber mengandung `cellRowY`, `detailFooterY`, `.device-card__actions`, `margin-top: auto` | Commit `4d9cca5`; `wpc-main-verify.mjs`; `wpc-main-ui-probe.mjs` | PASS |

| T84 | Daftarkan printer di produksi | Pengguna menyetujui penambahan printer. Salin dua perangkat bertipe Printer dari `wpc_audit` ke `public` dengan ID baru; backup daftar lama | Kartu EPSON dan RICOH tampil di 5173 dengan tombol sejajar | `RICOH MP C4504` dan `EPSON L360 Series` dibuat di `public`; EPSON default. Probe UI 5173: dua kartu, tombol pertama keduanya `top: 711`, `gap: 8`, preview ada | Backup `wpc-public-devices-backup.json`; skrip `wpc-add-public-printers.mjs`; `wpc-main-ui-probe.mjs` | PASS |

| T85 | QR Kanban hanya part number | Pengguna meminta QR tidak lagi berisi JSON lengkap dan scan tetap jalan. Ubah nilai `QRCodeCanvas` jadi part number uppercase; JSON lengkap tetap di `CompletedBox.kanban`; tambah resolver kode polos yang memetakan ke box belum terpakai | QR cetak berisi part number; scan tetap membuat request memakai data box tersimpan | Backend 104/104, frontend 72/72, typecheck dan build PASS. Probe 5173: `qrUsesPartNumber true`, `qrStillUsesPayload false`, kartu printer tetap sejajar. Probe scan `50120W000P` di 4000 → 409 `Tidak ada box Kanban untuk 50120W000P yang siap discan.` | `docs/superpowers/specs/2026-11-26-kanban-qr-part-number-only-design.md`; `docs/superpowers/plans/2026-11-26-kanban-qr-part-number-only.md`; `wpc-qr-scan-route-probe.mjs` | PASS (preview) |

| T86 | QR cetak ikut part number | Pengguna melaporkan preview sudah part number, tetapi cetakan masih QR JSON lengkap. Akar: `handleSpool` dan `handleTestPrint` memakai canvas QR tersembunyi sendiri yang masih berisi JSON, bukan canvas komponen preview. Tambah helper `kanbanQrValue` di `kanbanLabelImage.ts` dan pakai di ketiga canvas | Semua jalur PNG — preview, uji cetak, spool produksi — menggambar QR dari part number yang sama | RED 2 test pada assertion tiga canvas, lalu GREEN. Backend 104/104, frontend 73/73, typecheck dan build PASS. Probe Vite 5173: ketiga file memakai `kanbanQrValue`, tidak ada `value: ...payload`; helper runtime menghasilkan `50120W000P` dari `' 50120w000p '`. Edge headless tidak punya `BarcodeDetector`, jadi dekode QR otomatis tidak tersedia | `frontend/tests/kanbanLabelPreview.test.ts`; `wpc-qr-content-probe.mjs` | PASS |

| T87 | Qty Kanban mengikuti master | Pengguna meminta perubahan jumlah per pallet di master data langsung dipakai cetak tanpa konfigurasi ulang. Akar: `packaging` dan `KanbanPartConfig.quantity` dua kolom terpisah; cetak membaca config. Tambah `syncKanbanQuantity` dan panggil dalam transaksi `PATCH /master/parts/:partNumber` serta `PATCH /master/stock-policy/:partNumber` | Ubah packaging 39 → 30, qty Kanban ikut 30; cetak berikutnya memakai 30 | RED 2 test, GREEN. Backend 106/106, build PASS. Probe DB audit dalam transaksi rollback: `5220BA42` 39 → 30. Probe live 4000: PATCH packaging 39 → 200, qty tetap 39. Riwayat box lama tidak diubah | `backend/tests/kanbanQtySync.test.ts`; `wpc-qty-sync-db-probe.cjs`; `wpc-qty-sync-live-probe.mjs` | PASS |

T72–T87 tidak mengubah kontrak `POST /printing/spool` (`{ printerId, pngBase64 }`), izin cetak, dan ukuran label. Status T60 tidak berubah. `main` lokal sudah memuat perubahan ini; tidak ada push. Printer thermal belum dipasang. Tidak ada uji pemindaian QR fisik, jadi belum ada bukti QR terbaca scanner.
