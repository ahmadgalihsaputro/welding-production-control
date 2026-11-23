# Laporan Verifikasi: Preview Kanban dan Cetak Langsung

Tanggal: 2026-11-23
Branch: `wpc-p1-p3-audit-fixes`
Ruangan kerja: worktree `034ceb/wpc-p1-p3-audit-fixes`
Status akhir: **DONE_WITH_CONCERNS** — code dan test untuk registrasi printer, auto-detect, ukuran, dan salinan sudah lulus; ukuran kertas fisik dan keterbacaan QR belum dibuktikan dengan bukti baru. Bagian cetak fisik lama (`3eebbac`) tetap menjadi bukti historis, bukan bukti kode HEAD saat ini.

## Ringkasan Eksekutif

Verifikasi lama memakai commit `3eebbac`: backend 63/63, frontend 16/16. Verifikasi HEAD saat ini: backend 79/79, frontend 20/20, typecheck backend dan frontend PASS, build frontend PASS. Preview di `/settings/printing` dan `/master/kanban` memakai komponen yang sama, QR di kanan, logo di kanan atas. Preview form Kanban Configuration kini juga memakai komponen yang sama; belum ada screenshot dari server worktree ini.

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
| T24 | Preview di browser pengguna | Buka `/settings/printing`, `/master/kanban`, dan form Kanban Configuration | Logo dan QR tampil di semua preview | Perbaikan kode ada di worktree ini, tetapi browser masih memuat server lama di port 5173 | Root cause: proses Vite/backend dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control` | BLOCKED |

### Temuan review branch dan perbaikannya

- `backend/src/lib/printSpool.ts`: nilai `PaperSize` awal 10× terlalu besar. `3937` hundredths-inch sama dengan 39,37 in, bukan 100 mm. Nilai benar: `100x150 → 394 × 591`, `80x100 → 315 × 394`, `60x80 → 236 × 315`. Test `printingSettings.test.ts` dan `printSpool.test.ts` diubah lebih dulu (RED), lalu konstanta diperbaiki (GREEN).
- `backend/src/routes/users.ts`: `windowsPrinterName` menerima string kosong atau spasi. Schema kini memakai `z.string().trim().min(1).nullable().optional()`, jadi nama hasil auto-detect tersimpan bersih dan device kosong ditolak saat registrasi. Test baru `backend/tests/deviceRegistration.test.ts` membuktikan RED → GREEN.
- Setelah perbaikan: backend 79/79, frontend 20/20, typecheck dan build PASS. Bukti fisik tetap BLOCKED.

### Tindakan yang perlu dilakukan pengguna

1. Hentikan backend dan frontend lama yang berjalan dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
2. Jalankan backend dari worktree ini dengan `DATABASE_URL` schema `wpc_audit`, `PORT=4100`, dan `CORS_ORIGIN=http://localhost:5273`.
3. Jalankan frontend dari worktree ini dengan `VITE_API_URL=http://localhost:4100/api` pada port `5273`, lalu buka `http://localhost:5273`.
4. Login sebagai `admin` atau `leader`, buka Device Management, daftarkan printer bertipe `Printer`, pilih nama hasil auto-detect, set status `online`, lalu simpan.
5. Buka Settings – Barcode & Printing, pilih `labelSize` dan `copies`, lalu simpan.
6. Login sebagai operator, buka antrean produksi, cetak kanban, pilih printer terdaftar, lalu klik Cetak label.
7. Ukur kertas hasil cetak dan pindai QR dengan scanner fisik. Kirim hasilnya agar T22 dan T23 dapat ditutup.
