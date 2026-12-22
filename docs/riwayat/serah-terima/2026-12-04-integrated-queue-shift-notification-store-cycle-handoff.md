# Integrated Queue, Shift, Notification & Store Cycle Handoff

**Date:** 2026-12-04
**Base:** local commit `7b4967a` (on top of `d10e4c5`, not pushed)
**Scope:** Store Out on Collect scan, card input/button symmetry, Operator Assy queue visibility. Shift, Bell notification, cross-role access, and Store In on print were completed in `7b4967a` and are unchanged here except where noted.

---

## 1. Card dan tombol cetak

**Akar masalah:** `.production-queue-card__quantity` memakai `display: grid` (label di atas input) dan `.btn` tanpa tinggi eksplisit, sehingga input dan tombol tidak sejajar.

**Fix (`frontend/src/styles/pages.css`):**
- Keduanya `height: 36px`, `align-items: center`, radius 8px konsisten.
- Input: border `var(--glass-border)`, background `var(--input-bg)`, `font-size: 13px`, angka mudah dibaca, focus ring accent.
- `.production-queue-card__actions` tetap `margin-top: auto` (tombol tidak terdorong teks panjang), `justify-content: flex-end`.
- Container query `max-width: 360px`: grid 2 kolom, input `flex: 1`, tombol full width — tetap simetris di card sempit.
- Perilaku cetak tidak berubah: 1 Kanban → tombol printer saja; >1 → input default 1, max stok Kanban tersedia + tombol.

**Belum diverifikasi visual di layar desktop fisik** (lihat §Manual).

## 2. Operator Assy melihat semua antrean Assy

**Penyebab:** `visibleQueueItems` (`backend/src/lib/queueAccess.ts`) memfilter operator berdasarkan area assignment (line + partNumbers), jadi hasil scan operator lain yang bukan areanya tidak terlihat.

**Fix:** operator sekarang difilter hanya per tipe department:
- `operator_assy` → semua item `Assy`
- `operator_sub_assy` → semua item `Sub_Assy`
- `operator_both` → `Assy` + `Sub_Assy`

Area assignment tetap dipakai untuk `authorizePrint`/`authorizeQueueMutation` (hak cetak tidak berubah). Tidak ada targetShift filter di backend maupun frontend (sudah dihapus di commit sebelumnya). Tidak ada duplikasi QueueItem — satu QueueItem, banyak pembaca.

Management sudah read-only all-access; Admin/Leader all-access; operator department lain tetap terbatas tipe-nya. SSE dan API konsisten: keduanya memakai `visibleQueueItems`/`canReceiveQueueEvent` yang sama.

## 3. Shift (ringkas — sudah selesai di `7b4967a`)

- Sumber kebenaran: `KanbanScanEvent.createdAt` (server) dikonversi ke `Asia/Jakarta`. Shift 1 = 07:30–<20:30, Shift 2 = 20:30–<07:30.
- Mapping final: Shift 1 scan → `targetShift 2`, `targetDate` = tanggal kalender scan; Shift 2 scan → `targetShift 1`, `targetDate` = tanggal kalender scan.
- `sourceShift`, `targetShift`, `targetDate` tersimpan permanen di event dan QueueItem; tidak dihitung ulang saat halaman dibuka, cetak, atau replay.
- Card: `Scan Shift 1 → Produksi Shift 2 · 2026-12-04`. Label cetak memakai `sourceShift` (Shift Kerja).
- Shift assignment user hanya untuk otorisasi, bukan shift kerja.

## 4. Notifikasi Bell (sudah selesai di `7b4967a`)

- Scan baru → dot merah di Bell, hanya Admin/Leader (`canReceiveScanEvent` backend + `canShowScanNotification` frontend).
- Tanpa toast sukses otomatis; dropdown hanya saat Bell diklik; `snapshot`/`ready` diabaikan.
- Dedupe stabil (`requestCode`/`queueItemId`), cap 50, read state per akun (`wpc.notifications.read.v2:<userId>`, `wpc.scan-notifications.v1:<userId>`).
- Notifikasi stok lama dan feedback scan gagal tetap berjalan.

## 5. Store Out pada Collect scan (baru)

**Siklus lengkap:** `Cetak Kanban berhasil → Store In → Collect Scan → Store Out → Antrean Produksi`.

**Implementasi (`backend/src/lib/scan.ts`, `createCollectScan`):**
- Di dalam transaksi scan (atomik dengan event scan + QueueItem), `applyStockMovement` dengan `delta: -qty`, `type: 'Collect Pickup'` (tipe movement existing, padanan Store Out), `reference: SCAN:<kanbanId>`, `location` = Store Assy dari Master Data.
- Kuantitas per scan = isi satu paket Kanban: `qty` sudah di-resolve caller via `resolveQtyPerKanban` (`KanbanPartConfig.quantity → ProductionPart.packaging → StockItem.packaging`). Tidak ada perkalian ganda dengan jumlah label.
- Lokasi: barcode path memakai `barcode.storeLocation` (sudah divalidasi sama dengan `KanbanPartConfig.storeLocation`); part-number path memakai `config.storeLocation ?? stock.location`.
- Stok tidak cukup → `InsufficientStoreStockError` → transaksi rollback (tidak ada QueueItem, event, ledger, atau plan update), respons 409:
  `Stok Store Assy tidak mencukupi untuk Part Number [PN]. Stok tersedia: [available], kebutuhan satu Kanban: [required].`
  Stok item tidak ada → 409 dengan pesan Master Data.
- Atomicity: `applyStockMovement` memakai conditional `updateMany` (`store >= -delta`); dua scan bersamaan tidak bisa membuat stok negatif. Ditambah advisory lock per idempotency key yang sudah ada.
- Idempotensi: replay dengan idempotency key sama mengembalikan hasil lama tanpa Store Out kedua; unique violation pada race di-handle via replay.
- Scope: hanya collect scan Assy/Sub_Assy. Alur Supplier (`Supply Issue`, `stockMovementForRequest`) tidak tersentuh — satu collect scan tidak bisa memicu Supply Issue.
- Store In pada print (`finalizeQueuePrint`, satu label = satu Store In, replay/`unknown` aman) tidak diubah.

**Contoh (test `collectStoreOut.test.ts`):** PN-001, Store Assy, isi Kanban 10, stok 100 → 1 scan: stok 90, 1 QueueItem, 1 ledger `Collect Pickup` qty −10, balance 90, location = Store Assy.

## 6. Bukti test

`backend/tests/collectStoreOut.test.ts` (9 test, semua pass):
1. Satu scan −10 dari stok 100, ledger/QueueItem/location/reference benar.
2. Replay key sama → stok sekali berkurang, 1 ledger, 1 QueueItem.
3. Dua scan sah beda key → −10 dua kali, 2 ledger.
4. Concurrent 2 operator, stok 15 vs butuh 10 → tepat 1 berhasil, stok 5, tanpa stok negatif.
5. Stok 9 < 10 → tolak 409, pesan lengkap, tanpa QueueItem/event/ledger, stok tetap 9.
6. Stok tepat 10 → sukses sampai 0.
7. Fallback qty tanpa config: `ProductionPart.packaging` 50 → −50.
8. Isi Kanban 1 → −1 per scan.
9. Lokasi inactive → tolak 400 tanpa Store Out.

Test lama disesuaikan (fixture, bukan logika):
- `scanCollect.test.ts`: stok fixture 0 → 1000 (scan kini butuh stok), cleanup ledger.
- `scanPartNumberQueue.test.ts`: stok fixture +250, cleanup ledger.
- `queueAccess.test.ts`: operator melihat semua item tipe-nya lintas area.

## 7. Hasil pemeriksaan

| Check | Status |
|---|---|
| Backend tests | ✅ 290/290 pass |
| Frontend tests | ✅ 187/187 pass |
| Backend typecheck (`tsc --noEmit`) | ✅ Clean |
| Frontend typecheck (via `tsc -b`) | ✅ Clean |
| Frontend build (`vite build`) | ✅ Success |
| `prisma validate` | ✅ Valid |
| `prisma migrate status` | ✅ Up to date, **tanpa perubahan DB** |
| `git diff --check` (core.whitespace cr-at-eol) | ✅ Clean |

## 8. Pengujian manual yang masih diperlukan

1. **Visual card** di desktop: input/tombol 36px sejajar pada 1, 2, 3, dan banyak card; PN panjang tidak merusak layout.
2. **Fisik**: Epson L360 spool + scanner — Store In nyata dan Store Out nyata di halaman Inventory/Stock Movement (setiap movement punya PN, lokasi, tipe `Store In`/`Collect Pickup`, qty, reference `PRINT:`/`SCAN:`, timestamp, user).
3. Operator Assy login: lihat scan operator lain real-time tanpa refresh.
4. Scan saat stok kurang: pesan 409 muncul jelas di UI operator.

## 9. Files changed (commit ini)

- `backend/src/lib/scan.ts` — Store Out di transaksi collect scan
- `backend/src/lib/queueAccess.ts` — operator visibility per tipe department
- `backend/tests/collectStoreOut.test.ts` — baru (9 test)
- `backend/tests/scanCollect.test.ts`, `scanPartNumberQueue.test.ts`, `queueAccess.test.ts` — fixture
- `frontend/src/styles/pages.css` — simetri input/tombol card

Larangan dihormati: tanpa push, tanpa amend `d10e4c5`/`7b4967a`, tanpa perubahan `DATABASE_URL`, tanpa trial DB/schema audit, tanpa hapus data operasional, tanpa enum movement baru.
