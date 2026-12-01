# Desain: Collect Plan + Auto Queue dari Scan Kanban

## Intent

Scan kanban collect jadi sinyal nyata konsumsi. Scan valid langsung membuat perintah produksi `QueueItem` untuk shift berikutnya, tanpa alokasi admin rutin. Admin mengelola `CollectPlan` sebagai target kebutuhan collect H+1 dan menangani exception.

## Goals

- Scan kanban Assy valid langsung masuk `QueueItem` target shift berikutnya (auto, tanpa alokasi admin).
- `kanbanId` unik per kartu fisik: kartu sama scan ulang ditolak; kartu berbeda part sama masuk sebagai kanban terpisah.
- `CollectPlan` baru untuk target kebutuhan collect per `collectDate + collectShift + line + partNumber`.
- Admin isi `planPcs`; `planKanban` dihitung otomatis dari master qty per kanban.
- Scan > plan diterima, masuk antrian, ditandai `over_plan`. Admin hanya menangani exception.
- Mapping shift: scan Shift 1 -> target Shift 2 hari sama; scan Shift 2 -> target Shift 1 hari berikutnya, pakai `ShiftConfig`.
- Master data jadi satu sumber resmi; duplikat sumber qty/packaging dilaporkan/dirapikan.
- Perintah produksi tetap berdasarkan `partNumber/model/line/qty/shift`. BOM/Sub Assy tidak berubah.

## Non-goals

- Tidak membangun alur shipping penuh. `deliveryDate` disimpan sebagai data plan, belum dipakai workflow.
- Tidak mengubah perilaku scan supplier QR polos selain sinkronisasi master data yang diperlukan.
- Tidak mengubah aturan BOM explode: hanya komponen `Sub_Assy` yang jadi auto `QueueItem`; nut/bolt/press/child part tidak menjadi `QueueItem`.
- Tidak mengubah HID global scanner receiver, pairing device, atau SSE dashboard kecuali field event yang diperlukan.
- Tidak push ke GitHub.

## Locked Decisions

1. **Identitas kartu**: QR kanban Assy wajib `kanbanId` unik per kartu fisik. Dedup/audit pakai `kanbanId`.
2. **Kartu lama**: QR tanpa `kanbanId` ditolak sampai dicetak ulang. Cetak ulang harus sync data master terbaru.
3. **Mode**: auto + plan. Scan langsung jadi `QueueItem`; `CollectPlan` adalah target/kontrol, bukan gate rutin.
4. **Over plan**: scan > sisa plan diterima. Order/queue tetap dibuat, ditandai `over_plan`/`unplanned`.
5. **Plan granularity**: unik `collectDate + collectShift + line + partNumber`.
6. **Qty plan**: admin isi `planPcs`; `planKanban` dihitung otomatis dari master qty per kanban (ceil). Keduanya disimpan.
7. **Shift mapping**: Shift 1 scan -> Shift 2 hari sama. Shift 2 scan -> Shift 1 hari berikutnya.
8. **Master data**: satu sumber resmi per konsep. Duplikat qty/packaging harus dirapikan.

## Current State (kode)

- `backend/src/lib/scan.ts`: `createProductionScanRequest` memvalidasi payload kanban JSON, memvalidasi master part/kanban/location, dedup by canonical barcode payload + advisory lock, cek `QueueItem` aktif / `ProductionRequest` pending / `CompletedBox`. Assy scan membuat `ProductionRequest` pending; Sub Assy direct queue.
- `backend/src/lib/queue.ts`: Assy `productionScanRouting` = pending; Sub Assy = allocated direct queue. `createQueueItemsForRequest` explode hanya komponen BOM `Sub_Assy`.
- `backend/src/routes/production.ts`: `/requests/scan` membuat production request; `/requests/:id/allocate` admin/leader alokasi manual jadi `QueueItem`.
- `backend/prisma/schema.prisma`: `KanbanPartConfig.quantity` ada; `StockItem.packaging` dan `ProductionPart.packaging` juga ada. `ProductionRequest` punya `barcodePayload`, `sourceShift`, `targetShift`, status pending/allocated. `QueueItem` punya `barcodePayload`, `sourceBarcodePayload`, `sourceShift`, `targetShift`.
- `ShiftConfig` punya jam kerja/break/overtime aktif.

## Proposed Design

### 1. Data Model

#### 1.1 Kanban identity

Perluas payload QR kanban Assy dengan `kanbanId` (string, unik per kartu fisik, stabil). Payload kanban baru wajib berisi `kanbanId`.

Opsi implementasi `kanbanId`:
- **Dipilih**: UUID/ULID yang dibuat saat cetak/generate kartu kanban dan disimpan di record cetak kanban jika diperlukan. Minimal, QR payload memuat `kanbanId`; server memvalidasi format dan memperlakukannya sebagai identitas kartu.

Schema impact:
- `QueueItem`: tambah `kanbanId String? @unique` (nullable untuk data lama; baru wajib untuk scan baru). Index/unique hanya berlaku nilai non-null di Postgres perlu perhatian; implementasi bisa pakai unique index partial bila perlu, atau kolom wajib untuk baris baru dengan guard aplikasi.
- `CompletedBox`: tambah `kanbanId String?` + index/unique sesuai kebutuhan dedup riwayat.
- `ProductionRequest`: tambah `kanbanId String?` untuk jejak/audit transisi; bila alur Assy tidak lagi membuat request pending, kolom tetap berguna untuk audit.
- `ScanEventLog`/audit baru (lihat 1.4) menyimpan `kanbanId`.

#### 1.2 CollectPlan

Tabel baru `CollectPlan`:

```prisma
model CollectPlan {
  id               String   @id @default(cuid())
  collectDate      DateTime @db.Date
  deliveryDate     DateTime? @db.Date
  period           Int?
  collectShift     Int
  line             String
  partNumber       String
  model            String
  planPcs          Int
  planKanban       Int
  scannedPcs       Int      @default(0)
  scannedKanban    Int      @default(0)
  overPcs          Int      @default(0)
  overKanban       Int      @default(0)
  status           String   @default("active") // active|closed|cancelled
  note             String?
  createdBy        String?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  part             ProductionPart @relation(fields: [partNumber], references: [partNumber], onDelete: Restrict)

  @@unique([collectDate, collectShift, line, partNumber])
  @@index([collectDate, collectShift, line])
}
```

Aturan:
- `planPcs` input admin. `planKanban = ceil(planPcs / qtyPerKanbanMaster)`.
- Simpan keduanya. Recalc saat master qty berubah? **Keputusan implementasi aman**: jangan silently mengubah plan historis; sediakan recalc eksplisit/admin action atau simpan snapshot `qtyPerKanbanAtPlan`. Design doc ini memilih **snapshot `qtyPerKanbanAtPlan`** agar plan stabil.
- `scannedPcs/scannedKanban` naik saat scan valid. `overPcs/overKanban` naik saat scan melebihi sisa plan.

#### 1.3 Scan event / trace

Tabel baru `KanbanScanEvent` (nama bisa disesuaikan):

```prisma
model KanbanScanEvent {
  id             String   @id @default(cuid())
  kanbanId       String
  partNumber     String
  model          String
  line           String
  qtyPcs         Int
  scanAt         DateTime @default(now())
  sourceShift    Int
  targetShift    Int
  targetDate     DateTime @db.Date
  actorId        String?
  actorName      String
  actorKind      String
  scannerDeviceId String?
  source         String
  collectPlanId  String?
  queueItemId    String?
  outcome        String   // accepted|rejected|over_plan|unplanned
  reason         String?
  createdAt      DateTime @default(now())

  @@index([kanbanId])
  @@index([scanAt])
  @@index([collectPlanId])
}
```

Gunanya: audit, cegah sengketa, dasar undo/exception admin.

#### 1.4 QueueItem extension

Tambah field jejak scan:
- `kanbanId String?`
- `scanEventId String?` atau relasi ke `KanbanScanEvent`
- `collectPlanId String?`
- `planStatus String?` (`normal|over_plan|unplanned`) atau enum
- `collectDate DateTime? @db.Date`

Jangan hapus field existing yang masih dipakai report/flow.

### 2. Master Data - Single Source

Aturan: satu konsep, satu sumber resmi.

| Konsep | Sumber resmi | Tindakan |
|---|---|---|
| Qty per kanban Assy/Sub Assy | `KanbanPartConfig.quantity` | Semua kalkulasi plan/scan/label baca ini. |
| Packaging StockItem | Turunan/sinkron dari master part/kanban policy; jangan sumber bebas | Audit mismatch; migrasi/skrip perbaikan. |
| ProductionPart.packaging | Turunan/sinkron atau alias ke sumber resmi | Sama: satu sumber, lainnya read-only/synced. |
| Barcode `qty` | Nilai kartu; **divalidasi** terhadap master | Bukan sumber kebenaran; mismatch ditolak. |

Implementasi awal: tambahkan fungsi resolver master qty, pakai di scan, plan calc, cetak/preview. Laporkan mismatch lewat endpoint/admin report atau log warning terstruktur.

### 3. Scan Flow (Assy Collect)

#### 3.1 Validasi

1. Parse QR JSON. Wajib field lama + `kanbanId`.
2. Tanpa `kanbanId` -> `400/422` dengan pesan "Kanban lama tanpa kanbanId. Cetak ulang kanban."
3. Validasi part/model/line/process/store/kanbanType/nextProcess/qty terhadap master aktif, seperti sekarang.
4. `qty` harus cocok dengan master qty per kanban resmi (atau aturan yang dikunci; default: sama dengan `KanbanPartConfig.quantity`).
5. Cek `kanbanId` belum pernah accepted (QueueItem aktif/selesai sesuai aturan bisnis, CompletedBox, atau KanbanScanEvent accepted). Kartu sama scan ulang -> `409`.

#### 3.2 Penentuan shift target

Gunakan `ShiftConfig` aktif:
- Tentukan shift sumber dari waktu scan (`now`) terhadap jam shift/break/overtime.
- Shift 1 -> target Shift 2, `targetDate = scanDate`.
- Shift 2 -> target Shift 1, `targetDate = scanDate + 1 day`.

Kasus di luar window shift: jangan tebak. Kembalikan error jelas atau butuh aturan fallback eksplisit. Design ini mengunci: **scan di luar window shift aktif ditolak** dengan pesan yang menyebut jam shift aktif.

#### 3.3 CollectPlan matching

Cari `CollectPlan` aktif: `collectDate=targetDate`, `collectShift=targetShift`, `line`, `partNumber`.

- Ada dan sisa cukup: buat queue normal, increment scanned.
- Ada tapi sisa kurang: tetap buat queue, increment scanned + over, outcome `over_plan`.
- Tidak ada: tetap buat queue, outcome `unplanned`.

Plan bukan gate.

#### 3.4 Pembuatan QueueItem

Scan valid Assy collect langsung membuat `QueueItem`:
- `status = waiting`
- `targetShift = target shift`
- `sourceShift = shift scan`
- `kanbanId = QR kanbanId`
- `collectPlanId` bila ada
- `planStatus = normal|over_plan|unplanned`
- `barcodePayload/sourceBarcodePayload` sesuai payload kanonik baru

Tidak membuat `ProductionRequest` pending untuk alur ini. Alur alokasi admin lama tidak dipakai untuk scan Assy collect baru.

#### 3.5 Atomicity

Dalam transaksi DB:
- lock/dedup `kanbanId`
- resolve plan row (lock row plan bila ada)
- update plan counters
- create `KanbanScanEvent`
- create `QueueItem`
- audit log

Publish SSE/dashboard event setelah commit.

### 4. API / UI

#### 4.1 Backend

- `POST /api/scan` / `processScanRequest`: cabang Assy baru memanggil flow collect-auto-queue.
- Endpoint CollectPlan CRUD: `GET/POST/PATCH/DELETE /api/production/collect-plans` (nama final saat implementasi), role admin/leader.
- Endpoint exception/summary: planned/scanned/remaining/over by shift/date/line.
- `GET /api/production/requests` tetap ada untuk kompatibilitas historis; Assy baru tidak bergantung padanya.

#### 4.2 Frontend

- Halaman admin CollectPlan: input `collectDate, deliveryDate, period, collectShift, line, partNumber, planPcs`; tampil `planKanban` auto.
- Dashboard/queue view: tampil badge `over_plan`/`unplanned` bila ada.
- Exception view: scan melebihi plan / tanpa plan / scan ditolak.

### 5. Compatibility / Migration

- Kartu lama tanpa `kanbanId`: ditolak. Perlu proses cetak ulang. UI cetak kanban harus menghasilkan QR baru dengan `kanbanId` dan data master sinkron.
- Data lama `QueueItem/CompletedBox` tanpa `kanbanId`: tetap valid historis; dedup baru fokus pada scan baru.
- `ProductionRequest` pending Assy lama: tetap bisa dilihat; alur baru tidak membuatnya. Tentukan kebijakan transisi (biarkan habis manual atau migrasi) saat implementasi.

### 6. Risks

- **Perubahan perilaku besar**: scan Assy tidak lagi pending allocation. Harus dikomunikasikan di UI dan test.
- **QR format berubah**: semua generator/cetak/validator harus sinkron.
- **Shift boundary**: waktu server/timezone/Jakarta harus konsisten dengan `ShiftConfig`.
- **Master data ganda**: cleanup packaging butuh audit data existing.
- **Unique partial index** untuk `kanbanId` nullable perlu desain migration yang aman.

## Testing Plan

- Unit: shift resolver (Shift 1->2 same day, Shift 2->1 next day, outside window rejected).
- Unit: plan qty calc (`planPcs -> planKanban`, ceil, master qty missing).
- Unit: scan payload validation (`kanbanId` required, old card rejected).
- Integration: same `kanbanId` second scan rejected 409; different `kanbanId` same part accepted.
- Integration: over plan accepted, queue created, plan counters/over incremented.
- Integration: no matching plan accepted as `unplanned`.
- Integration: scan creates `QueueItem` directly, no pending `ProductionRequest`.
- Integration: BOM/Sub Assy unchanged.
- Regression: supplier scan, HID/manual flow, dashboard SSE.
- Verification: backend/frontend test, typecheck, build, `git diff --check`; smoke manual di `localhost:5173` / DB `public`.

## Open Questions for Spec Review

Tidak ada blocker besar; keputusan utama terkunci. Detail implementasi yang diserahkan ke plan:
- Format `kanbanId` (UUID v4/ULID) dan panjang field.
- Apakah `CompletedBox` juga wajib unique by `kanbanId` untuk semua riwayat.
- Kebijakan transisi `ProductionRequest` pending Assy lama.
- Bentuk UI CollectPlan (halaman baru vs tab di existing planning).
