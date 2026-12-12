# Stage 0 — Baseline dan Discovery

Tanggal: 2026-12-10
Repo: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`
Branch: `main`
Commit: `d1d3b6ebf787a13fa59f2cb22aa7a21a831b6d57` (`Admin Rule`)
Status working tree saat mulai dan saat selesai Stage 0: bersih (`git status --short` kosong).
Sifat: baca dan uji baca-saja. Tidak ada perubahan source, schema, migration, atau data.

---

## 1. Ringkasan

Fondasi alur yang ada sudah benar untuk dipakai ulang:

- scan collect memakai satu transaksi dengan advisory lock;
- stok diubah lewat conditional update atomik;
- shift memakai jam Asia/Jakarta;
- print memakai idempotency key dan Store In terjadi setelah job diterima spooler;
- `CollectPlan` sudah menyimpan rencana per tanggal + shift + line + part.

Yang belum ada adalah perencanaan mingguan berbasis kapasitas:

1. Tidak ada tabel weekly plan, approval, atau release.
2. Belum ada engine perhitungan kebutuhan dan pembagian beban ke Shift 1/2.
3. Data Master yang dibutuhkan engine belum lengkap:
   - `ProductionPart.cycleTime` kosong untuk semua 5 part Assy;
   - `ShiftConfig` Shift 1 menyimpan overtime 9 menit, bukan 200 menit;
   - kapasitas produksi hanya satu angka global `pcsPerHour`, bukan per part.
4. Collect scan saat ini langsung membuat `QueueItem` dan Store Out. Perubahan ke
   "Store Out saja" belum ada dan harus ditunda ke Stage 7 dengan feature flag.

Kesimpulan: Stage 1 harus dimulai dari keputusan sumber cycle time dan koreksi data
kapasitas shift. Tanpa itu algoritma pembagian beban tidak dapat dihitung dengan benar.

---

## 2. Baseline teknis

| Komponen | Nilai |
|---|---|
| Backend | Node ESM TypeScript, Express 4, Prisma 5.22, Zod |
| Frontend | React + Vite + TypeScript |
| Database | PostgreSQL `wpc`, schema `public` |
| Backend aktif | `http://127.0.0.1:4000/api` |
| Frontend aktif | `http://127.0.0.1:5173/` |
| Test backend | `tsx --test tests/*.test.ts` (48 file) |
| Test frontend | `tsx --test tests/*.test.ts` (31 file) |
| Timezone | `Asia/Jakarta` |

### Isi database saat baseline (baca-saja)

| Tabel | Jumlah |
|---|---|
| ProductionPart | 31 |
| StockItem | 31 |
| KanbanPartConfig | 26 |
| BomComponent | 55 |
| Routing | 5 |
| QueueItem | 3 |
| LedgerEntry | 4 |
| ScheduleItem | 5 |
| MaterialRequest | 5 |
| CompletedBox / ShiftRecord / NGRecord / BufferItem | 0 |
| StockItem tanpa ProductionPart | 0 |

Part Assy di Master Data hanya 5:

| Part | Line | Model | Packaging | cycleTime |
|---|---|---|---|---|
| 5220AU50 | Robot G | RN | 39 | null |
| 5220BA42 | Robot G | RN | 39 | null |
| 75110B000P | Robot G | RV | 25 | null |
| 75110C000P | Robot G | RXMHEV | 25 | null |
| 75114W000P | Robot G | RNE | 35 | null |

---

## 3. Arsitektur dan alur lama

```text
Scanner
  │ POST /api/scan
  ▼
scanProcess
  │ 1. resolve shift + tanggal target (collectShift)
  │ 2. Store Out atomik (StockItem.store >= qty)
  │ 3. tulis KanbanScanEvent
  │ 4. buat QueueItem (queue.ts, nomor global)
  │ 5. hitung status plan (CollectPlan: planned / over_plan / unplanned)
  ▼
QueueItem (status pending, printStatus pending)
  │ print lewat Windows Spooler (QueuePrintJob)
  ▼
finalizeQueuePrint
  │ spool diterima
  │ Store In sekali (idempotent)
  ▼
QueueItem complete / archived
```

Aturan shift yang berlaku di kode (`collectShift.ts`):

| Kejadian | Target |
|---|---|
| Scan Shift 1 | tanggal yang sama, Shift 1 |
| Scan Shift 2 | tanggal produksi berikutnya, Shift 1 |
| Scan 00:00–07:29 | sesi Shift 2 hari sebelumnya |
| Shift config tidak aktif | scan ditolak |

Jendela shift resmi: Shift 1 `07:30–20:29`, Shift 2 `20:30–07:29`.

Alur collect saat ini sudah membuat antrean. Ini berbeda dari target akhir
(weekly plan → approval → release → collect scan hanya Store Out).

---

## 4. Inventaris model yang relevan

| Model | Baris | Isi penting | Status untuk fitur |
|---|---|---|---|
| `ProductionPart` | 126 | partNumber, line, type, models, packaging, cycleTime, cycleGroupId | dipakai; cycleTime kosong |
| `StockItem` | 392 | store, buffer, safetyStock, maxStore, packaging, location | dipakai; sumber baseline stok |
| `LedgerEntry` | 429 | movement, qty, before/after, reference, user | wajib untuk semua perubahan stok |
| `KanbanPartConfig` | 508 | partNumber, model, quantity | sumber qty per kanban |
| `CollectPlan` | 217 | collectDate, collectShift, line, partNumber, planPcs, planKanban, counter scan | dipakai ulang / perlu dievaluasi |
| `KanbanScanEvent` | 245 | scan per kanban, queueItemId | histori scan |
| `QueueItem` | 274 | type, line, partNumber, taken, targetShift, collectDate, printStatus, archived | dipakai; tidak punya targetDate eksplisit |
| `QueuePrintJob` | 554 | idempotency, spoolStatus | dipakai |
| `ShiftConfig` | 481 | start, end, break, workHours, maxOvertimeMinutes | dipakai; data S1 salah |
| `AppSetting` | 548 | preferences, notifications, production-calendar, production-capacity | dipakai |
| `ScheduleItem` | 180 | partNumber, model, target, actual, status, shift, dueTime, line | **tidak punya tanggal**; belum bisa jadi weekly plan |
| `ProductionRequest` | 196 | request per tanggal + shift | tidak dipakai untuk weekly plan |
| `Routing` | 465 | process, cycleTime, machine | hanya 5 baris; perlu dicek isinya |

Model baru yang kemungkinan diperlukan di Stage 3–6 (belum dibuat):

- `WeeklyProductionPlan` (periode, status, pembuat, approver, revisi);
- `WeeklyProductionPlanLine` (customer, part, demand, kebutuhan, sisa);
- `WeeklyProductionPlanDay` (tanggal, shift, qty, waktu, status overload);
- relasi ke `QueueItem` untuk release yang idempotent.

Keputusan final tabel ada di Stage 1 setelah business rule disetujui.

---

## 5. Inventaris API yang relevan

### Production (`/api/production`)

| Method | Path | Akses | Fungsi |
|---|---|---|---|
| GET | `/queue` | semua terautentikasi, difilter area | daftar antrean |
| PATCH | `/queue/:id` | leader/admin | update item |
| PUT | `/queue/order` | leader/admin | urut ulang |
| PATCH | `/queue/:id/cancel` | leader/admin | arsipkan |
| PATCH | `/queue/:id/restore` | leader/admin | pulihkan |
| PATCH | `/queue/:id/complete` | operator/leader/admin | selesai |
| GET | `/queue/print-jobs` | leader/admin | status spool |
| GET | `/results` | semua | hasil produksi |
| GET | `/schedules` | semua | schedule |
| GET/POST/PATCH/DELETE | `/collect-plans` | admin/leader/management (baca), admin/leader (tulis) | rencana collect |
| POST | `/collect-plans/preview` | admin/leader | preview kanban |

### Inventory (`/api/inventory`)

| Method | Path | Akses | Catatan |
|---|---|---|---|
| GET | `/stock`, `/overview`, `/stock/:partNumber` | terautentikasi | baca stok |
| GET | `/ledger` | terautentikasi | histori ledger |
| POST | `/adjustment` | **admin dan leader** | perlu ditinjau: requirement hanya admin |
| GET/POST | `/buffer` | admin/leader | buffer |

### Settings (`/api/settings`)

| Method | Path | Akses |
|---|---|---|
| GET/PUT | `/production-calendar` | semua / admin |
| GET/PUT | `/production-capacity` | semua / admin |
| GET/PUT | `/shift-config` | semua / admin |
| GET/PUT | `/preferences`, `/notifications` | semua / admin |

### Master (`/api/master`)

Tersedia CRUD part, model, machine, BOM, routing, cycle-time, location, dan shift.
`GET /api/master/cycle-time` dan `PATCH /api/master/cycle-time` sudah ada, tetapi
nilai `ProductionPart.cycleTime` masih kosong.

---

## 6. Temuan yang memblokir akurasi perhitungan

### B-01 — `cycleTime` tidak pernah terisi (Critical untuk engine)

`seed.ts` membaca cycle time dari kolom spreadsheet yang kosong:

- Assy: `positiveNumber(row[5])`, padahal kolom 5 kosong; kolom 4 adalah `Max Store`.
- Sub Assy: `positiveNumber(row[10])`, kolom 10 kosong.

Akibat: 0 dari 5 part Assy punya cycle time. Engine tidak bisa mengubah demand
menjadi jam produksi tanpa sumber cycle time.

Pilihan yang perlu diputuskan di Stage 1:

1. Admin mengisi cycle time per part di Master Data (detik/pcs), atau
2. memakai `production-capacity.pcsPerHour` global (default 40) sebagai fallback, atau
3. memakai Routing.cycleTime bila 5 baris routing sudah benar.

Rekomendasi: cycle time per part sebagai sumber utama, kapasitas global hanya fallback
yang ditandai di UI.

### B-02 — Overtime Shift 1 tersimpan 9 menit (High)

`seed.ts` mengubah sel Excel `0.147916666666667` (pecahan hari) menjadi
`Math.round(0.1479 * 60) = 9` menit. Shift 1 saat ini:

```text
start 07:30, end 16:30, workHours 8, maxOvertimeMinutes 9
```

Requirement: Shift 1 normal 8 jam + overtime 3.33 jam = 11.33 jam (200 menit overtime).

Shift 2 sudah benar: `workHours 7`, `maxOvertimeMinutes 150` (2.5 jam) = 9.5 jam.

Perbaikan data dan seed harus disetujui sebelum Stage 4. Jangan mengubah data
operasional tanpa persetujuan pengguna.

### B-03 — Kapasitas global, bukan per part (Medium)

`POST/PUT /api/settings/production-capacity` hanya menyimpan satu angka `pcsPerHour`
(default 40). Engine butuh kapasitas per part atau per proses. Jangan mencampur
dua sumber tanpa aturan prioritas yang eksplisit.

### B-04 — `QueueItem` tidak punya tanggal target eksplisit (Medium)

Tanggal target dibawa lewat `collectDate` dan `targetShift`. Weekly plan butuh tanggal
per hari dan per shift yang eksplisit. Stage 6 harus menambah kolom atau tabel relasi
dan menjaga kompatibilitas item lama (nullable).

### B-05 — Collect scan masih membuat antrean (Medium, terjadwal)

`scan.ts` / `scanProcess.ts` membuat `QueueItem` dan Store Out dalam satu transaksi.
Target akhir: collect scan hanya Store Out; antrean berasal dari release weekly plan.
Perubahan ini adalah Stage 7 dan harus memakai feature flag, bukan diubah sekarang.

### B-06 — Adjustment stok dapat dilakukan leader (Medium)

`POST /api/inventory/adjustment` memakai `requireRole('admin', 'leader')`.
Requirement peran menyebut koreksi stok hanya admin. Perlu keputusan dan test peran
di stage yang menangani stock baseline.

### B-07 — Tidak ada role `superuser` (Low)

Enum `Role` hanya berisi `operator_assy`, `operator_sub_assy`, `operator_both`,
`leader`, `admin`, `management`. Requirement menyebut admin/superuser. Perlu
diputuskan apakah `admin` dianggap superuser atau perlu role baru.

### B-08 — Data uji frontend masih memakai mock dan localStorage (Low)

`frontend/src/data/productionPlanning.ts` membaca cycle time dari localStorage
(`wpc.production-cycle-times.v2`) dan data part dari mock. Jangan memakai jalur ini
untuk perhitungan produksi. Semua perhitungan harus di backend.

---

## 7. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Cycle time kosong | perhitungan jam dan overload salah | isi Master Data atau set fallback eksplisit |
| Overtime S1 9 menit | kapasitas S1 salah ~190 menit | koreksi data + seed dengan persetujuan |
| Dua sumber kapasitas | angka tidak konsisten | satu urutan prioritas, tampilkan sumbernya |
| Release tidak idempotent | antrean ganda | kunci unik plan+revisi+line+shift, transaksi |
| Pembulatan kanban | demand hilang | simpan sisa dan tampilkan peringatan |
| Perubahan collect scan terlalu dini | alur operasional rusak | Stage 7, feature flag, rollback |
| Test integrasi DB | data operasional berubah | jalankan hanya di DB uji terisolasi |
| Duplikasi logika frontend | hasil beda | engine hanya di backend |

---

## 8. Baseline test dan build

| Perintah | Lokasi | Hasil |
|---|---|---|
| `npx prisma validate` | backend | schema valid |
| `npm run typecheck` | backend | lulus |
| `npm run build` | backend | lulus |
| `npm run typecheck` | frontend | lulus |
| `npm run build` | frontend | lulus (vite, 1778 modul) |
| `npm test` (unit non-DB) | backend | **202 pass, 0 fail** |
| `npm test` | frontend | **190 pass, 0 fail** |

Catatan: 18 file test backend yang menyentuh database tidak dijalankan pada Stage 0
agar schema `public` tetap read-only. File tersebut akan dijalankan pada stage
berikutnya memakai database uji terisolasi.

File test backend yang menyentuh database:

```text
collectPlanRoute, collectStoreOut, devicePairingValidation, deviceRegistration,
kanbanQtySync, qrPartNumberScan, queueLabelPrint, scan, scanCollect,
scanIdempotency, scanPartNumberQueue, scanPending, scanProcess, scanRateLimit,
scanRoute, schemaCollectPlan, shiftWindows, stock
```

Regresi wajib untuk Stage 7 (collect transition): `scanCollect`, `scanIdempotency`,
`collectStoreOut`, `queueCancelPrint`.

---

## 9. Skill dan sumber acuan

- `using-superpowers` (aturan proses).
- `brainstorming` akan dipakai sebelum desain Stage 1.
- `writing-plans` untuk rencana implementasi setelah business rule disetujui.
- `test-driven-development` untuk engine dan route baru.
- `systematic-debugging` bila ada kegagalan test.
- `verification-before-completion` sebelum klaim selesai.

Acuan data:

- `backend/prisma/schema.prisma`
- `backend/prisma/seed.ts`
- `KOMPOSISI RB.G.xlsx` sheet `Komposisi` dan `Jam Kerja`
- `docs/superpowers/audits/WPC-FULL-SYSTEM-AUDIT.md`
- `docs/superpowers/handoffs/2026-12-WPC-HIGH-PRIORITY-FIXES.md`
- `PRD.md`, `wpc-erd.dbml`

---

## 10. Definisi selesai Stage 0

- [x] Baseline git dicatat.
- [x] Arsitektur dan alur lama dipetakan.
- [x] Model dan API relevan diinventaris.
- [x] Data Master diperiksa; gap cycle time dan overtime ditemukan.
- [x] Baseline test dan build dicatat.
- [x] Risiko dan pertanyaan bisnis dicatat.
- [x] Dokumen stage dibuat.
- [x] Tidak ada perubahan source atau data.
