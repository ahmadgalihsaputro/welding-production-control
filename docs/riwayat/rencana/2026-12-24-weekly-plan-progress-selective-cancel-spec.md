# Spesifikasi: Progress Kanban Tercetak dan Pembatalan Sebagian Weekly Plan

Tanggal: 2026-12-24
Status: rancangan, belum diimplementasikan

## Tujuan

1. Menampilkan progress per line, part number, shift, dan tanggal produksi berdasarkan Kanban yang sudah tercetak.
2. Mengizinkan Admin dan Leader membatalkan sisa antrean yang belum tercetak pada Shift 1 atau Shift 2, baik item tertentu maupun semua item yang memenuhi syarat pada shift terpilih.

## Batasan

- Progress memakai `QueueItem.printedKanbans` / `printedQty`, bukan status produksi selesai atau stok selesai.
- Pembatalan hanya untuk item yang belum tercetak. Item yang sudah tercetak, dipindai, diproses, atau memiliki bukti produksi wajib dipertahankan.
- Tidak ada perubahan schema database pada tahap ini.
- Satu request pembatalan menargetkan satu shift: `1` atau `2`.
- Admin tetap memegang aksi lama yang hanya Admin: buat, edit, hitung, jadwalkan, setujui, rilis, batalkan seluruh rencana, dan hapus rencana.
- Leader mendapat akses lihat daftar/detail Weekly Plan dan aksi pembatalan sebagian, tanpa aksi Admin lain.
- Pengujian otomatis memakai mock/unit test. Tidak ada mutasi database live di test.

## Aturan Progress

Sumber data: `QueueItem` aktif yang terhubung ke rencana melalui `WeeklyPlanReleaseSlot -> WeeklyProductionPlanDay -> WeeklyProductionPlanLine`.

Kelompok progress: `line`, `partNumber`, `model`, `productionDate`, `targetShift`.

Rumus per kelompok:

- `plannedUnits`: jumlah `QueueItem` aktif (`archived = false`) pada kelompok.
- `printedUnits`: jumlah item aktif dengan `printedKanbans > 0`.
- `remainingUnits`: `plannedUnits - printedUnits`.
- `cancelledUnits`: jumlah item arsip pada kelompok, ditampilkan terpisah.
- `percent`: `Math.round(printedUnits / plannedUnits * 100)` bila `plannedUnits > 0`; `null` bila tidak ada unit aktif.
- Ringkasan total dan per shift memakai penjumlahan kelompok yang sama.

Progress hanya tersedia setelah rencana dirilis dan memiliki antrean. Rencana draft/preview menampilkan pesan bahwa progress muncul setelah rilis, bukan `0%` palsu. Item berstatus `printing` atau `unknown` tetap dihitung belum tercetak dan tidak bisa dibatalkan.

Kontrak respons `GET /api/weekly-plan/:id/progress`:

```ts
interface WeeklyPlanProgressResponse {
  planId: string
  released: boolean
  generatedAt: string
  totals: WeeklyPlanProgressSummary
  shifts: Record<'1' | '2', WeeklyPlanProgressSummary>
  rows: WeeklyPlanProgressRow[]
}

interface WeeklyPlanProgressSummary {
  plannedUnits: number
  printedUnits: number
  remainingUnits: number
  cancelledUnits: number
  percent: number | null
}

interface WeeklyPlanProgressRow extends WeeklyPlanProgressSummary {
  line: string
  partNumber: string
  model: string
  productionDate: string
  targetShift: 1 | 2
  queueItems: Array<{
    id: string
    no: number
    kanban: string
    taken: number
    printedQty: number
    printedKanbans: number
    printStatus: string
    status: string
    archived: boolean
    cancelable: boolean
    cancelBlockReason: string | null
  }>
}
```

## Aturan Pembatalan Sebagian

Endpoint baru: `POST /api/weekly-plan/:id/cancel-items` dengan role `admin` atau `leader`.

Body:

```ts
interface WeeklyPlanCancelItemsInput {
  targetShift: 1 | 2
  queueItemIds?: string[] // kosong berarti semua item yang memenuhi syarat pada shift terpilih
  reason?: string         // maksimal 500 karakter, disimpan di history
}
```

Validasi dan transaksi:

1. Kunci rencana dengan `lockWeeklyPlan`, lalu kunci baris `QueueItem` target dengan `FOR UPDATE` dalam transaksi yang sama.
2. Rencana harus ada dan berstatus `draft` atau `approved`. Rencana `cancelled` ditolak `400`.
3. Semua item harus milik rencana ini melalui release slot dan memiliki `targetShift` sama dengan `targetShift` request. Item milik rencana lain, shift lain, atau ID tidak dikenal ditolak `409`.
4. Mode item tertentu bersifat atomik: jika satu item saja tidak memenuhi syarat, tidak ada item yang dibatalkan. Respons `409` memuat daftar `blockers` per item.
5. Mode semua item pada shift terpilih memilih otomatis item aktif yang memenuhi syarat. Item yang sudah tercetak/diproses dipertahankan dan dikembalikan di `preserved`; request tidak gagal hanya karena item itu ada. Jika tidak ada item yang bisa dibatalkan, respons `409`.
6. Item memenuhi syarat pembatalan hanya bila:
   - `archived = false`
   - `status = waiting`
   - `printStatus = pending`
   - `printedQty = 0`, `printedKanbans = 0`, `stock = 0`
   - tidak ada `scanEventId`, `kanbanId`, `collectPlanId`
   - tidak ada `QueuePrintJob`, `KanbanScanEvent`, atau `CompletedBox` yang terkait item/kanban
7. Item yang lolos diarsipkan (`archived = true`, `archivedAt`, `archivedBy = actor.name`), bukan dihapus. Data cetak, stok, dan item tercetak tidak disentuh. Release slot dipertahankan agar relasi rencana dan riwayat tidak hilang.
8. Rencana tetap `approved`/status semula. `revision` increment 1 dan history event `cancel-queue-items` dicatat berisi shift, mode, alasan, daftar item dibatalkan, dan ringkasan item dipertahankan.
9. Jika kondisi item berubah di tengah transaksi (misalnya mulai dicetak), transaksi rollback dan endpoint mengembalikan `409`.

Respons sukses:

```ts
interface WeeklyPlanCancelItemsResponse {
  planId: string
  targetShift: 1 | 2
  cancelled: Array<{ id: string; partNumber: string; productionDate: string; pcs: number }>
  preserved: Array<{ id: string; partNumber: string; productionDate: string; reason: string }>
  progress: WeeklyPlanProgressResponse
}
```

## Perilaku UI

- Kartu Shift 1/2 menampilkan progress per tanggal, line, dan part number: `x/y Kanban tercetak`, persentase, dan sisa. Sumber tetap data tersimpan/rilis, bukan preview.
- Tombol `Batalkan Sebagian Antrean` tampil untuk Admin dan Leader pada rencana `approved` yang sudah punya antrean.
- Dialog pembatalan memiliki pilihan Shift 1/Shift 2, daftar item dengan checkbox, tombol `Pilih semua sisa belum tercetak`, alasan opsional, dan ringkasan jumlah yang akan dibatalkan.
- Item yang tidak memenuhi syarat tampil nonaktif dengan alasan singkat dan tidak ikut terkirim.
- Setelah sukses, detail rencana, progress, antrean, dan history dimuat ulang.
- Leader melihat halaman Weekly Plan dalam mode baca; kontrol edit/rilis/hapus/batalkan seluruh rencana tetap khusus Admin.

## Di Luar Lingkup

- Perubahan skema database atau migrasi.
- Pembatalan item yang sudah tercetak/sebagian tercetak.
- Menghapus riwayat cetak/stok atau membalik Store In.
- Pembatalan lintas dua shift dalam satu request.
- Push/upload ke GitHub.
