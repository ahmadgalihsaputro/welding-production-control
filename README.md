# Welding Production Control (WPC)

WPC membantu tim welding merencanakan produksi dan membagi pekerjaan ke antrean operator. Operator memakai pemindaian QR/Kanban dan label cetak untuk menjalankan pekerjaan. Tim produksi dapat mencatat hasil, produk yang tidak sesuai, dan pergerakan stok, lalu melihatnya dalam laporan.

README ini adalah panduan tunggal proyek. Dokumen arsitektur, riwayat keputusan, dan indeks dokumentasi ada di [`docs/`](docs/).

## Peta folder

| Folder | Isi |
|---|---|
| [`frontend/`](frontend/) | Halaman dan tampilan yang dibuka pengguna (React + TypeScript + Vite). |
| [`backend/`](backend/) | Layanan API, aturan produksi, skema database, dan tes (Node.js + Express + Prisma). |
| [`docs/`](docs/) | Panduan, peta proyek, riwayat keputusan, dan bukti uji. |
| [`data/`](data/) | Workbook komposisi Robot G. |

## Prasyarat

- Node.js 20+
- PostgreSQL 14+
- `pg_dump` (opsional, untuk fitur backup)

## Menjalankan aplikasi untuk pengembangan

Gunakan dua terminal. Jalankan perintah dari folder masing-masing.

### Backend

1. Salin `backend/.env.example` ke `backend/.env` lalu sesuaikan:

   ```env
   PORT=4000
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/wpc?schema=public
   JWT_SECRET=change-me-in-production
   JWT_EXPIRES_IN=15m
   CORS_ORIGIN=http://localhost:5173
   ```

2. Install dependency dan siapkan database:

   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma migrate deploy
   npm run prisma:seed
   npm run dev
   ```

Server berjalan di `http://localhost:4000` (health check: `GET /health`).

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Vite mem-proxy `/api` ke `http://localhost:4000`, sehingga tidak perlu konfigurasi CORS untuk development. Untuk backend di host lain, salin `frontend/.env.example` menjadi `frontend/.env` dan isi:

```env
VITE_API_URL=http://alamat-backend:4000/api
```

### LAN wireless scanner (scanner nirkabel di jaringan lokal)

Agar perangkat lain di LAN bisa membuka frontend dan backend, aktifkan bind LAN secara eksplisit.

Backend (Windows PowerShell):

```powershell
$env:HOST='0.0.0.0'
$env:CORS_ORIGIN='http://<IP-PC-LAN>:5173,http://localhost:5173'
npm run dev
```

Backend (bash):

```bash
HOST=0.0.0.0 CORS_ORIGIN=http://<IP-PC-LAN>:5173,http://localhost:5173 npm run dev
```

Frontend:

```bash
VITE_API_URL=http://<IP-PC-LAN>:4000/api npm run dev -- --host 0.0.0.0
```

Windows PowerShell:

```powershell
$env:VITE_API_URL='http://<IP-PC-LAN>:4000/api'
npm run dev -- --host 0.0.0.0
```

- `HOST=0.0.0.0`: backend mendengar di semua interface LAN; default `127.0.0.1`.
- `CORS_ORIGIN`: allowlist eksplisit, pisahkan dengan koma; `*` (wildcard) ditolak; tidak ada akses publik tanpa daftar origin. Origin frontend `http://<IP-PC-LAN>:5173` harus diizinkan.
- `VITE_API_URL=http://<IP-PC-LAN>:4000/api`: tanpa proxy `/api`, perangkat lain memanggil backend langsung; ganti `<IP-PC-LAN>` dengan IP LAN PC backend.
- Vite `--host 0.0.0.0`: buka `http://<IP-PC-LAN>:5173` dari perangkat lain di jaringan yang sama.
- Halaman simulator tersembunyi: `/tools/scanner-simulator`, mis. `http://<IP-PC-LAN>:5173/tools/scanner-simulator`; tidak ada di `navigation.ts`, sidebar, module tabs, atau menu utama.
- **No public internet exposure**: mode ini hanya untuk jaringan LAN tepercaya; jangan ekspos backend maupun frontend ke internet publik.

**Pairing-only wireless payload.** Scanner nirkabel mengirim hanya `POST /api/scan` ke backend dengan body `{ "code": "SCN-XXXXXXXX|<barcode>" }`; kode pairing `SCN-XXXXXXXX` adalah satu-satunya kredensial device (device `Scanner` + `online` di Device Management, kode unik). Tanpa token pengguna, kredensial device hanya boleh untuk scan; **tidak** memberi akses membaca data maupun SSE. Peran dan otorisasi scan tidak berubah. Scan HID dan form manual memakai token pengguna. Backend yang menentukan tujuan QR.

**SSE behavior.** Dashboard realtime memakai `GET /api/scan/events` dengan `Content-Type: text/event-stream`, `Authorization: Bearer <token pengguna>`, dan `Accept: text/event-stream`; kode pairing device tidak diterima. Server mengirim frame `snapshot`, lalu frame `scan`, plus heartbeat `: heartbeat` tiap 25 detik. Klien memakai `fetch` stream, bukan `EventSource`; koneksi dibersihkan saat klien disconnect. `CORS_ORIGIN` harus menyertakan origin frontend.

### Database lokal di dalam repo

Repo ini menyertakan cluster PostgreSQL lokal di `.pgdata` pada port `5433`:

```bash
/usr/lib/postgresql/16/bin/pg_ctl -D .pgdata -o "-p 5433 -k /tmp" -l /tmp/wpc-pg.log start
/usr/lib/postgresql/16/bin/createdb -h localhost -p 5433 -U postgres wpc
```

`DATABASE_URL` untuk cluster tersebut:

```text
postgresql://postgres@localhost:5433/wpc?schema=public
```

### Seed dari Excel

`npm run prisma:seed` membaca langsung workbook `KOMPOSISI RB.G.xlsx` di root project:

- Sheet **Komposisi**: part Assy/Sub Assy, line, cycle time, model, packaging, max store, komponen press/bolt-nut/child, BOM, dan stock item.
- Sheet **Jam Kerja**: konfigurasi shift, jam kerja, dan batas overtime.

Data seed bersifat idempoten (upsert): aman dijalankan ulang. BOM untuk part yang dikelola seed dihapus lalu dibuat ulang dari Excel. Untuk memperbarui hanya data yang berasal dari workbook, gunakan:

```bash
npm run prisma:sync-workbook
```

Sinkronisasi khusus ini berjalan dalam transaksi dan hanya memperbarui part produksi, kebijakan stock master (kategori, packaging, dan max store), BOM, model, serta shift. Stok aktual, buffer, safety stock, lokasi, user, dan konfigurasi lain yang sudah ada tidak ditimpa. `prisma:seed` tetap menjalankan seluruh proses seed termasuk data pendukung dan akun demo.

Data pendukung yang ikut di-seed: model produksi, mesin, lokasi inventory, kanban config, device, app settings, work area, user demo, dan 5 contoh material request.

### Akun demo

Semua akun memakai password `wpc123`.

| Employee ID | Username | Role | Work area |
| --- | --- | --- | --- |
| AD001 | `admin` | admin | Semua |
| LD001 | `leader` | leader | Assy |
| OA001 | `operator.assy` | operator_assy | Assy |
| OS001 | `operator.subassy` | operator_sub_assy | Sub Assy |
| OB001 | `operator.both` | operator_both | Assy + Sub Assy |
| MG001 | `management` | management | Plant management |

Login memakai `identifier` yang dapat berupa username atau employee ID:

```bash
curl -X POST http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"identifier":"AD001","password":"wpc123"}'
```

Endpoint publik: `/health`, `/api/auth/login`, `GET /api/scan/pending`, dan `POST /api/scan` dalam mode pairing-only. Endpoint lain memerlukan header:

```text
Authorization: Bearer <token>
```

`POST /api/scan` menerima dua mode. Scanner nirkabel memakai kode pairing sebagai satu-satunya kredensial, tanpa token pengguna. Prefix tiap hasil scan wajib `SCN-XXXXXXXX|<barcode>`, dan device harus `online` di Device Management. Kode pairing harus unik per scanner. HID dan form manual memakai token pengguna. Backend yang menentukan tujuan QR.

## Script

### Backend

```bash
npm run dev            # tsx watch
npm run build          # compile ke dist/
npm start              # jalankan hasil build
npm run typecheck      # tsc --noEmit
npm test               # tes murni (node:test)
npm run test:db        # tes integrasi DB/HTTP
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run prisma:sync-workbook
npm run db:start       # PostgreSQL lokal port 5433
npm run db:stop
npm run demo:stage4    # demo Stage 4 opt-in
npm run uat            # runtime UAT
```

### Frontend

```bash
npm run dev        # Development server (hot reload)
npm run build      # Typecheck + build produksi ke folder dist/
npm run preview    # Preview hasil build
npm run test       # Tes frontend (memakai tsx dari backend)
npm run typecheck  # TypeScript check tanpa build
```

## Ringkasan API

Base URL: `/api` (kecuali `/health`).

| Prefix | Modul | Fungsi |
|---|---|---|
| `/health` | `app.ts` | Health check layanan. |
| `/api/auth` | `modules/auth/auth.ts` | Login, identitas aktif, profil, ganti password. |
| `/api/users` | `modules/users/users.ts` | User, role, area kerja, skill, device, pairing. |
| `/api/settings` | `modules/settings/settings.ts` | Setting aplikasi, backup, restore. |
| `/api/dashboard` | `modules/dashboard/dashboard.ts` | KPI, tren, antrean, mesin, alert. |
| `/api/production` | `modules/production/production.ts` | Request produksi, queue, jadwal, collect plan, hasil, NG. |
| `/api/material` | `modules/material/material.ts` | Request material, antrean supplier, stok, buffer. |
| `/api/inventory` | `modules/inventory/inventory.ts` | Stok, store, buffer, ledger, adjustment. |
| `/api/scan` | `modules/scan/scan.ts` | Scan, pending, devices, SSE events. |
| `/api/master` | `modules/master/master.ts` | Part, model, mesin, BOM, routing, cycle time, shift, lokasi, Kanban, work area. |
| `/api/report` | `modules/report/report.ts` | Laporan produksi, NG, inventory, material usage, transaksi, audit. |
| `/api/printing` | `modules/printing/printing.ts` | Printer, spool, test print, pemulihan status cetak. |
| `/api/weekly-plan` | `modules/weekly-plan/weeklyPlanRoutes.ts` | Daftar, detail, riwayat, draft, hitung, jadwal, pembatalan, approval, release. Operasi tertentu memerlukan gate Stage 4. |

Detail kontrak route ada di file modul masing-masing di `backend/src/modules/`. Peta API lengkap ada di [`docs/arsitektur/struktur-proyek.md`](docs/arsitektur/struktur-proyek.md).

Error umum:

- `422`: validasi Zod gagal, berisi `errors[]`.
- `409`: unique constraint.
- `404`: data/route tidak ditemukan.
- `400`: aturan bisnis (stok tidak cukup, part belum terdaftar, dll).

## Struktur singkat

### Frontend

- `src/pages/`: halaman per modul (auth, dashboard, production, material, inventory, master, reports, users, settings, tools).
- `src/components/`: komponen layout, UI, chart, scanner, weekly-plan, brand.
- `src/lib/`: client API dan helper domain.
- `src/contexts/`: state bersama (auth, tema, preferensi, antrean, shift, konfirmasi).
- `src/data/`: menu, mock/demo, data lini dan komposisi Robot G.
- `src/styles/`: token tema dan stylesheet.
- `tests/`: tes frontend.

Teknologi: React 18, TypeScript 5.6, Vite 5, React Router 6, CSS murni dengan design tokens, chart SVG buatan sendiri, font Poppins, light/dark mode.

### Backend

- `src/app.ts`, `src/server.ts`: registrasi middleware/route dan startup server.
- `src/modules/`: auth, dashboard, inventory, master, material, printing, production, report, scan, settings, users, weekly-plan.
- `src/shared/`: helper lintas fitur (Prisma, kalender, shift, antrean, scan, stok, Kanban, work area).
- `src/middleware/`, `src/config/`: auth, otorisasi, rate limit, error, environment.
- `prisma/`: schema dan migrasi PostgreSQL.
- `tests/`: unit test dan tes integrasi DB/HTTP.
- `scripts/`: alat manual audit/check/verify/SQL/excel/fix-data.

## Bacaan berikutnya

- [Indeks dokumentasi](docs/README.md)
- [Struktur proyek](docs/arsitektur/struktur-proyek.md)
- [Kebutuhan produk](agent/PRD.md)
- [Catatan progres](agent/PROGRESS.md)
- [Pekerjaan berikutnya](agent/NEXT-STEP.md)
