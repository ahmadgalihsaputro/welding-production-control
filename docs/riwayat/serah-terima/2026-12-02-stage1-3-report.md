# WPC Scanner — Tahap 1-3 Report (2026-12-02)

Baseline: `1155d87` (branch `main`, tidak di-push). Database: `postgresql://postgres:123456@localhost:5432/wpc?schema=public`.

## TAHAP 1 — Concurrency & deduplication

### Akar masalah
- `useGlobalScanReceiver` memakai `busyRef` global: scan kedua saat request pertama berjalan dibuang.
- `createScanDedupe()` 1,5 detik membuang scan Part Number sama meski itu transaksi sah (dua kartu berbeda).
- Replay idempotency key yang balapan (concurrent) masuk ke unique violation lalu dijawab 409, bukan replay queue item yang sama.

### Perubahan
- Hook: hapus `busyRef` dan dedupe kode. Setiap scan membuat `idempotencyKey` baru dan dikirim paralel.
- `createCollectScan`: advisory lock memakai `idempotencyKey` (fallback `kanbanId`); unique violation pada replay -> baca ulang event + queue item dan kembalikan `queueItemId` yang sama.
- `scanDedupe.ts` tetap ada karena dipakai `ScannerSimulatorPage` (alat uji), bukan jalur operasional.

### Bukti — PASS
- Backend `npm test`: **240/240 pass**.
- Test baru `scanPartNumberQueue.test.ts`:
  - 5 retry paralel key sama → 1 queue item, 1 scan event.
  - 5 scan paralel key berbeda → 5 queue item, 5 scan event.
- API nyata (DB utama, `operator.assy`, part `75114W000P`):
  - 5 request paralel key berbeda → `201 x5`, 5 `queueItemId` unik, DB 5 queue item + 5 event.
  - 3 replay paralel key yang sama → `201 x3`, 1 `queueItemId`, sama dengan batch pertama.
  - Baris uji dihapus; DB kembali 0 queue item / 0 scan event.
- Frontend: **160/160 pass**, `tsc -b` pass, `vite build` pass.

### Batas HID — FAIL (by design, bukan bug backend)
Test `interleaved HID bursts from two keyboards fuse into one invalid code` membuktikan dua keyboard HID pada satu PC tidak dapat dipisahkan: karakter bercampur menjadi satu kode acak. Backend menolak karena bukan Part Number terdaftar, tetapi identitas perangkat tetap tidak diketahui. Multiple scanner pada satu PC **harus** lewat gateway/API langsung, bukan HID.

## TAHAP 2 — Verifikasi QR

### Perubahan
- Nilai QR dipindah ke modul murni `frontend/src/lib/kanbanQr.ts`: `normalize(Part Number)` = trim + uppercase.
- `kanbanLabelImage.ts` hanya me-re-export, semua jalur (preview, test print, production) tetap memakai helper yang sama.
- Test roundtrip encode (`qrcode`) → decode (`jsqr`) untuk `5220BA42`, `75114W000P`, `MF927320`.

### Bukti
- **PASS** — decode QR (matriks QR standar) hanya menghasilkan Part Number, bukan JSON.
- **BLOCKED** — decode PNG label hasil `createKanbanLabelPng` di browser dan decode cetakan fisik. Tidak ada printer/decoder fisik di sesi ini. Tidak diklaim PASS.

### QR lama
Tidak ada perubahan format. Jalur scan JSON lama masih diterima backend untuk transisi, tetapi generator QR hanya mengeluarkan Part Number. Tidak ada fallback yang menambahkan data ke QR baru.

## TAHAP 3 — Audit Master Data (read-only, tanpa mutasi)

### Fakta database `public`
| Item | Nilai |
|---|---|
| `ProductionPart` | 14 record, semua `active` |
| `StockItem` | 31 record |
| `KanbanPartConfig` | **0 record** |
| Production part tanpa StockItem | 0 |
| StockItem tanpa ProductionPart | 17 (Press Part 10, Bolt/Nut 6, Child Part 1) |
| Mismatch `ProductionPart.packaging` vs `StockItem.packaging` | 0 |
| Store location tidak valid | 0 |
| Part dengan >1 model | 8 (`5220K814`, `50162B000P`, `5220AU52`, `5220K826`, `5220BA53`, `50120W000P`, `751B8W000P`, `75130C000P`) |

### Keputusan sumber kebenaran
| Atribut | Sumber resmi | Data turunan |
|---|---|---|
| Part Number | `ProductionPart.partNumber` | Queue, scan, label |
| Part Type | `ProductionPart.type`; supplier tanpa ProductionPart memakai kategori `StockItem` | Routing antrean |
| Model | `ProductionPart.models` (harus tunggal) atau `KanbanPartConfig.model` | Queue |
| Line | `ProductionPart.line` | Queue |
| Process | `ProductionPart.process` | Queue/audit |
| Qty per kanban | `KanbanPartConfig.quantity` → `ProductionPart.packaging` (Assy/Sub Assy) → `StockItem.packaging` (supplier) | CollectPlan, label, scan |
| Store Location | `KanbanPartConfig.storeLocation` → `StockItem.location`, divalidasi ke `InventoryLocation` | Label, scan |

Tidak ada dua sumber tanpa urutan: urutan di atas adalah aturan resolusi yang dipakai `kanbanMaster.ts` dan `createProductionScanFromPartNumber`.

### Kesimpulan sinkronisasi
- **Tidak ada penulisan data.** Tidak ditemukan mismatch qty/lokasi yang aman diperbaiki, jadi tidak ada sinkronisasi massal dan tidak ada data dummy.
- **Exception**: 8 part multi-model tidak bisa discan sampai `KanbanPartConfig` diisi admin lewat UI Kanban Config. Mengisi otomatis akan menebak `nextProcess`/`printer`, jadi tidak dilakukan.
- `KanbanPartConfig` kosong bukan tabel mati: UI `/kanban-items` membaca tabel ini dan create/update memvalidasi model ke `ProductionPart.models`.

## TAHAP 4-6 — Status
- **NOT STARTED** — Device credential (hash secret, rotasi, revoke, signing) dan wireless gateway. Tidak ada scanner fisik/Wi-Fi untuk verifikasi; implementasi tanpa perangkat akan menjadi klaim kosong.
- **NOT TESTED** — SSE dashboard manual (publish-after-commit sudah tercakup test backend; snapshot/list belum diuji end-to-end di sesi ini).

## File berubah
```
frontend/src/hooks/useGlobalScanReceiver.ts
frontend/src/lib/kanbanQr.ts (baru)
frontend/src/lib/kanbanLabelImage.ts
frontend/tests/kanbanQrValue.test.ts (baru)
frontend/tests/kanbanLabelPreview.test.ts
frontend/tests/globalScanReceiver.test.ts
frontend/tests/scannerHid.test.ts
frontend/package.json, frontend/package-lock.json (devDeps qrcode, jsqr, @types/qrcode)
backend/src/lib/scan.ts
backend/tests/scanPartNumberQueue.test.ts
docs/superpowers/handoffs/2026-12-02-stage1-3-report.md
```
