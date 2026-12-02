# Plain Part-Number Scan → Queue Handoff (2026-12-02)

## Status
Priority 1 dari master prompt (scan Part Number polos langsung ke antrean) selesai dan terverifikasi di database utama `public`, port `4000`.

## Akar masalah yang ditemukan
1. `frontend/src/lib/scannerHid.ts` hanya menerima prefix `SCN-` atau payload JSON. QR yang dicetak (`kanbanQrValue()`) berisi Part Number polos, jadi hasil scan tidak pernah dikirim.
2. `useGlobalScanReceiver` hanya mengirim `source: 'hid'` untuk payload JSON, sehingga scan HID polos jatuh ke jalur manual tanpa pairing.
3. `createProductionScanFromPartNumber` mewajibkan `KanbanPartConfig` (tabel kosong di DB utama) dan memilih `part.models[0]` (terlarang).
4. `resolveKanbanScanCode` hanya mengenali Assy/Sub_Assy.
5. Tidak ada idempotensi untuk jalur produksi.

## Perubahan
- `scannerHid.ts`: menerima Part Number polos (charset `[A-Z0-9._/-]`, min 8 karakter, burst <= 40 ms, terminator Enter). Karakter burst di-`preventDefault` agar tidak bocor ke input.
- `useGlobalScanReceiver.ts`: semua scan HID mengirim `source: 'hid'` + `idempotencyKey` unik per scan.
- `scan.ts`:
  - `createCollectScan` menerima field eksplisit; dedupe payload hanya untuk kanban JSON legacy.
  - Replay `idempotencyKey` mengembalikan `queueItemId` yang sama.
  - `createProductionScanFromPartNumber` mengambil model/qty/store location dari Master Part + KanbanPartConfig + StockItem, tanpa `models[0]`; model ambigu → 409.
  - `resolveKanbanScanCode` mengenali 6 tipe part; tipe supplier diarahkan ke antrean supplier.
- `scanProcess.ts`: `Press_Part`/`Child_Part`/`Bolt`/`Nut` → antrean supplier (sesuai routing master prompt).
- Prisma: `KanbanScanEvent.idempotencyKey` (nullable, unique). Migrasi `20261202090000_kanban_scan_idempotency` + migrasi pending `20261201023444_extend_queue_type_all_parts` sudah diterapkan.
- `queue.ts`: `sourceBarcodePayload` boleh null.

## Bukti (bukan klaim)
- Backend `npm test`: 238/238 pass.
- Frontend `tsx --test tests/*.test.ts`: 157/157 pass.
- Frontend `tsc -b`: pass. `vite build`: pass.
- API nyata, DB utama, user `operator.assy` (HID):
  - `POST /api/scan` `{code:'75114W000P', source:'hid'}` → 201 `destination: assy`, `queueItemId: cmx5t9iq90003a6dr04ueo8ty`.
  - Replay `idempotencyKey` sama → 201, `queueItemId` sama.
  - `idempotencyKey` baru, part sama → 201, `queueItemId` berbeda (`cmx5t9irf0008a6drspeb9vvr`).
  - `5220K816` (Press Part) → 201 `destination: supplier`, `pcsPerBox: 50`, `stockMovedAtScan: false`.
  - Tanpa auth → 403.
- Baris uji di atas sudah dihapus setelah verifikasi. DB kembali: `queueItems 0`, `scanEvents 0`, `materialRequests 5` (baseline).

## Belum selesai / risiko
- HID masih memerlukan sesi login di PC (jalur device credential belum dipakai untuk HID). Itu batas simulasi Code to PC, bukan target final.
- Belum ada gateway/background service untuk scanner Wi-Fi/Bluetooth/2.4 GHz.
- QR cetak sudah Part Number saja (`kanbanQrValue`), tetapi belum diverifikasi dengan decoder pada hasil cetak fisik.
- DB utama belum punya `KanbanPartConfig` sama sekali; qty produksi saat ini memakai `ProductionPart.packaging`/`StockItem.packaging`. Sumber resmi qty perlu ditetapkan di tahap sinkronisasi master.
- `KanbanPartConfig` kosong juga berarti jalur scan JSON legacy akan gagal sampai config diisi.
- Dedupe frontend 1,5 detik masih membuang dua scan Part Number identik yang sangat berdekatan dari PC yang sama.

## File berubah
```
backend/prisma/schema.prisma
backend/prisma/migrations/20261202090000_kanban_scan_idempotency/migration.sql
backend/src/lib/queue.ts
backend/src/lib/scan.ts
backend/src/lib/scanProcess.ts
backend/tests/scanPartNumberQueue.test.ts
backend/tests/scanProcess.test.ts
frontend/src/hooks/useGlobalScanReceiver.ts
frontend/src/lib/scannerHid.ts
frontend/tests/globalScanReceiver.test.ts
frontend/tests/scannerHid.test.ts
```
