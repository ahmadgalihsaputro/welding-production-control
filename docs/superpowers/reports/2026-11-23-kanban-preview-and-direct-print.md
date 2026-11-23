# Laporan Verifikasi: Preview Kanban dan Cetak Langsung

Tanggal: 2026-11-23
Branch: `wpc-p1-p3-audit-fixes`
Ruangan kerja: worktree `034ceb/wpc-p1-p3-audit-fixes`
Status akhir: **DONE_WITH_CONCERNS** — verifikasi ulang setelah commit `d354159`; seluruh test otomatis lulus, printer di luar daftar kini ditolak 400, tetapi cetak fisik masih gagal karena cacat PowerShell pada event `PrintPage`.

## Ringkasan Eksekutif

Verifikasi ulang memakai commit `d354159`. Test backend 63/63 lulus, test frontend 16/16 lulus, typecheck dan build kedua paket lulus. Preview di `/settings/printing` dan `/master/kanban` memakai komponen yang sama, QR di kanan, logo di kanan atas. Tujuh dari delapan detail identik; field `Printer` berbeda (perbedaan kosmetik yang sudah diketahui, sumber data berbeda).

Dua cacat lama sudah teratasi: batas body Express kini 2mb sehingga PNG base64 ≈219 KB diterima, dan printer di luar daftar kini mengembalikan HTTP 400 `{"message":"Printer tidak diizinkan"}` tanpa kertas maupun job.

Uji cetak langsung **masih gagal** dengan cacat baru. Browser mengirim PNG ke `POST /api/printing/spool`, backend memanggil `spoolPngToPrinter`, lalu PowerShell gagal saat menetapkan event handler:

```text
The property 'PrintPage' cannot be found on this object. Verify that the property exists and can be set.
```

Backend mengembalikan HTTP 502 `{"message":"Gagal mencetak label"}` untuk kedua printer. Tidak ada print job di `RICOH MP C4504`, `EPSON L360 Series`, maupun `Microsoft Print to PDF`. Karena `$doc.PrintPage += {...}` gagal sebelum `$doc.Print()`, risiko `Dispose()` langsung dan keterbacaan label fisik tetap belum terverifikasi. Sesuai aturan task, verifikasi dihentikan pada cacat kode ini; tidak ada perbaikan kode produksi yang dilakukan.

## Lingkungan Uji

| Item | Nilai |
|---|---|
| Database | `postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit` |
| Password DB | `123456` (nilai di brief `postgres` ditolak oleh server: `Authentication failed`) |
| Backend | `PORT=4100`, `JWT_SECRET=wpc-audit-secret`, `CORS_ORIGIN=http://localhost:5273` |
| Frontend | `VITE_API_URL=http://localhost:4100/api`, Vite `--host 127.0.0.1 --port 5273` |
| Penyimpangan port | Port 4000 dan 5173 sudah dipakai proses milik sesi lain dari `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`. Proses tersebut tidak dihentikan. |
| Perbaikan data uji | Hanya schema `wpc_audit`: `operator.assy`, `operator.subassy`, `leader` diubah ke `shiftMode='rotating'`, `shiftBase=1`, `shiftAnchorDate=2026-11-23`. Untuk verifikasi ulang, item antrean Assy segar dibuat: `cmwszqjpd00018nl2vgnl84ys`, `5220BA42`, 39 pcs, `waiting`, shift 1. Tidak ada perubahan kode produksi. |
| Printer | `RICOH MP C4504` (WSD, `Normal`) dan `EPSON L360 Series` (USB002, `Normal`) |
| Artefak verifikasi ulang | `wpc-backend-4100-rerun.log`, `wpc-frontend-5273-rerun.log`, `wpc-printjobs-rerun.log`, `wpc-playwright-result.json` (ditimpa dengan hasil segar) |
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
| T8 | Cetak fisik Assy → RICOH | Login `operator.assy`, area `Robot G · Assy`, buka `/production/assy-queue`, klik `Cetak Kanban`, pilih `RICOH MP C4504`, klik `Cetak label` | HTTP 200 dari `POST /api/printing/spool`, job nyata di RICOH, kertas keluar | Body diterima (batas 2mb), namun PowerShell gagal: `The property 'PrintPage' cannot be found on this object.` Backend → `HTTP 502 {"message":"Gagal mencetak label"}`. UI: `Kanban tersimpan, tetapi cetak langsung gagal: Gagal mencetak label`. `Get-PrintJob RICOH MP C4504` → 0 job. Kertas tidak dapat diamati agent | `wpc-backend-4100-rerun.log`: `Failed to spool label ... PrintPage`, `PrinterName = 'RICOH MP C4504'`, `POST /api/printing/spool 502 568.868 ms`; `wpc-playwright-result.json` `print_assy_ricoh.response.status=502`; `wpc-printjobs-rerun.log` tanpa `JOB`; `03-assy-queue.png`, `04-assy-ready-to-print.png` | FAIL |
| T9 | Cetak fisik Sub_Assy → EPSON | Login `operator.subassy`, area `Robot G · Sub Assy`, buka `/production/queue`, klik `Cetak Kanban`, pilih `EPSON L360 Series`, klik `Cetak label` | HTTP 200 dari `POST /api/printing/spool`, job nyata di EPSON, kertas keluar | PNG 164.121 byte terkirim ke printer benar, PowerShell gagal dengan error `PrintPage` yang sama. Backend → `HTTP 502 {"message":"Gagal mencetak label"}`. `Get-PrintJob EPSON L360 Series` → 0 job. Kertas tidak dapat diamati agent | `wpc-backend-4100-rerun.log`: `Failed to spool label ... PrintPage`, `PrinterName = 'EPSON L360 Series'`, `POST /api/printing/spool 502 508.483 ms`; `wpc-playwright-result.json` `print_subassy_epson.response.status=502`; `wpc-printjobs-rerun.log` tanpa `JOB`; `05-subassy-queue.png`, `06-subassy-ready-to-print.png` | FAIL |
| T10 | Printer di luar daftar | Request terautentikasi `POST /api/printing/spool` dengan `printer: "Microsoft Print to PDF"` | HTTP 4xx, tanpa kertas | `HTTP 400 {"message":"Printer tidak diizinkan"}`. Tidak ada print job/kertas | `wpc-playwright-result.json` `unlisted_printer_reject {status:400, body:"{\"message\":\"Printer tidak diizinkan\"}"}`; `wpc-backend-4100-rerun.log` `POST /api/printing/spool 400 4.522 ms - 37`; `Get-PrintJob Microsoft Print to PDF` → 0 job | PASS |
| T11 | Izin di luar area | Login `operator.assy`, buka antrean Sub_Assy; uji izin juga tercakup `printAccess.test.ts` | Tidak ada tombol cetak; akses ditolak | `printButtons=0`; test izin backend 4/4 lulus | `out_of_area_assy_on_subassy`; `✔ operator may not print another area type` | PASS |
| T12 | Risiko PowerShell `-Command` + `Dispose()` | Amati eksekusi spooler Windows saat cetak fisik | `PrintDocument.Print()` benar-benar mengantri job meski `Dispose()` langsung dipanggil | **Gagal lebih awal**: PowerShell kini berjalan, tetapi `$doc.PrintPage += {...}` di `backend/src/lib/printSpool.ts:43` ditolak: `The property 'PrintPage' cannot be found on this object. Verify that the property exists and can be set.` `$doc.Print()` tidak pernah dipanggil, sehingga perilaku `Dispose()` tidak teruji | `wpc-backend-4100-rerun.log` berisi `Failed to spool label Error: Command failed: powershell.exe -NoProfile -NonInteractive -Command ...`, baris `$doc.PrinterSettings.PrinterName = 'RICOH MP C4504'` / `'EPSON L360 Series'`, serta `stderr: "The property 'PrintPage' cannot be found..."`; `wpc-printjobs-rerun.log` tanpa `JOB` | FAIL |
| T13 | Risiko PNG font/logo dan QR canvas `display:none` | Periksa PNG hasil render di browser | PNG 900×1300, logo dan QR terbaca, QR tersembunyi tetap tergambar | PNG 900×1300; piksel non-putih logo 3.392, QR 90.041–93.110, header/detail terisi. QR tidak bisa didekode otomatis (`BarcodeDetector` tidak tersedia di Edge headless). Karena T8/T9 gagal, tidak ada lembar fisik yang dapat diamati untuk keterbacaan | `07-generated-label-assy.png`, `08-generated-label-subassy.png`; hasil `wpc-png-inspect.mjs` dari run sebelumnya, masih berlaku (renderer tidak berubah di `d354159`) | PASS (render PNG); BLOCKED (keterbacaan fisik) |
| T14 | Hook `kanban-printable` tanpa style | Cari CSS `.kanban-printable` / `@media print` dan amati screenshot | Tidak ada efek merusak layout | Tidak ada aturan CSS untuk hook tersebut; layout preview normal di semua screenshot | `grep` pada `frontend/src/styles` → `No matches found`; screenshot T6, T8, T9 | PASS |

## Bukti Penting Mentah

```text
Verifikasi ulang setelah d354159:

POST /api/printing/spool 502 568.868 ms - 34
POST /api/printing/spool 502 508.483 ms - 34
POST /api/printing/spool 400 4.522 ms - 37

Failed to spool label Error: Command failed: powershell.exe -NoProfile -NonInteractive -Command ...
  $doc.PrinterSettings.PrinterName = 'RICOH MP C4504'
The property 'PrintPage' cannot be found on this object. Verify that the property exists and can be set.
  stderr: "The property 'PrintPage' cannot be found on this object. ...\r\n"

  $doc.PrinterSettings.PrinterName = 'EPSON L360 Series'
The property 'PrintPage' cannot be found on this object. Verify that the property exists and can be set.

Browser (wpc-playwright-result.json):
print_assy_ricoh.response = {status:502, body:"{\"message\":\"Gagal mencetak label\"}"}
print_subassy_epson.response = {status:502, body:"{\"message\":\"Gagal mencetak label\"}"}
unlisted_printer_reject = {status:400, body:"{\"message\":\"Printer tidak diizinkan\"}"}

Get-PrintJob -PrinterName 'RICOH MP C4504'     -> jobs=0
Get-PrintJob -PrinterName 'EPSON L360 Series'  -> jobs=0
Get-PrintJob -PrinterName 'Microsoft Print to PDF' -> jobs=0

wpc-printjobs-rerun.log:
MONITOR_START 2026-11-23T15:15:47.69326+07:00
(tidak ada baris JOB selama monitor aktif)
```

## Daftar Screenshot

Semua screenshot di bawah ditimpa dengan tangkapan segar dari verifikasi ulang `d354159`.

- `docs/superpowers/reports/screenshots/01-settings-printing.png`
- `docs/superpowers/reports/screenshots/02-master-kanban.png`
- `docs/superpowers/reports/screenshots/03-assy-queue.png`
- `docs/superpowers/reports/screenshots/04-assy-ready-to-print.png`
- `docs/superpowers/reports/screenshots/05-subassy-queue.png`
- `docs/superpowers/reports/screenshots/06-subassy-ready-to-print.png`
- `docs/superpowers/reports/screenshots/07-generated-label-assy.png`
- `docs/superpowers/reports/screenshots/08-generated-label-subassy.png`

## Cacat yang Ditemukan

1. **Cacat aktif — event `PrintPage` gagal ditetapkan** — `backend/src/lib/printSpool.ts:43` menjalankan `$doc.PrintPage += {...}` di PowerShell. Runtime menolak: `The property 'PrintPage' cannot be found on this object. Verify that the property exists and can be set.` Akibatnya `$doc.Print()` tidak pernah dipanggil, tidak ada job Windows, tidak ada kertas, dan backend mengembalikan 502 `Gagal mencetak label`. Perlu perbaikan kode spooler; verifikasi dihentikan di sini sesuai aturan task.
2. **Cacat lama sudah teratasi di `d354159`** — batas body Express kini 2mb sehingga PNG base64 ≈219 KB diterima; printer di luar daftar kini mengembalikan 400 `Printer tidak diizinkan` (T10 PASS).
3. **Perbedaan kosmetik yang sudah diketahui — field `Printer` pada preview** — Settings menampilkan `Default belum diatur`, Kanban menampilkan `Printer default` untuk konfigurasi yang sama. Status T7 tetap FAIL sesuai penilaian sebelumnya; tidak mengubah alur cetak.

## Batasan Verifikasi

- Agent tidak dapat mengamati kertas secara langsung. Klaim hardware tidak dibuat; bukti yang tersedia ialah antrean print job Windows, yang kosong.
- Karena cacat T12, `$doc.Print()` tidak pernah tercapai. Perilaku `$doc.Dispose()` langsung setelah `Print()`, serta keterbacaan label pada lembar fisik, tetap tidak dapat dibuktikan.
- QR pada PNG tergambar (piksel non-putih terdeteksi), tetapi dekode otomatis tidak tersedia di Edge headless. Tidak ada bukti keterbacaan oleh scanner fisik.
- Tidak ada perubahan kode produksi yang dilakukan pada task ini. Perbaikan `d354159` berasal dari controller dan sudah dikunci sebelum verifikasi ulang ini.
