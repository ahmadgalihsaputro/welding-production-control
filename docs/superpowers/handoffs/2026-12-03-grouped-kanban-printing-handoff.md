# Grouped Kanban Printing Handoff — 2026-12-03

**Status:** Implementation complete. Backend 261/261, Frontend 176/176, typecheck + build pass. Migration applied. Local commits only; **not pushed**.

---

## 1. Ringkasan Eksekutif

Leader queue (Assy / Sub Assy / Supplier) sekarang mencetak Kanban **per grup Part Number**:

- Item antrean dengan **type/line/shift/collectDate/Part Number sama** digabung jadi satu kartu grup.
- **Satu tombol "Cetak" + satu input jumlah** per grup — bukan satu tombol per item.
- Input jumlah dibatasi `1..availableKanbans` (sisa Kuanta yang belum dicetak).
- Setiap klik mencetak `qty` label berurutan lewat **Windows Spooler** (`/api/printing/spool`), satu request per label.
- `QueueItem.status` produksi **tidak berubah**; yang berubah hanya `printStatus` + `printedQty` (buku besar cetak). Tidak ada `CompletedBox`, tidak ada stock movement.
- Riwayat cetak terekam di `QueuePrintJob` (idempoten via `requestId`).
- Admin jadi **monitoring-only**; **leader dan operator** (yang on-shift) bisa mencetak.
- SSE (`/api/scan/events`) + quiet refetch membuat antrean ter-update tanpa refresh manual setelah cetak.

---

## 2. Ruang Lingkup & Batasan

| In Scope | Out of Scope |
|----------|--------------|
| Cetak grup dari Leader/Operator queue page | Perubahan mekanisme cetak baru (tetap Windows Spooler) |
| Quantity selector per grup Part Number | Cetak A4 sheet dari queue page |
| Toast notifikasi sukses/gagal | Dialog print browser (`window.print()` dilarang) |
| Riwayat `QueuePrintJob` idempoten | Perubahan payload QR (tetap Part Number saja) |
| Ukuran label `100x150` hardcoded (thermal) | Fetch `getPrintingSettings` dari queue page |

---

## 3. Arsitektur & Data Flow

```
Leader/Operator klik "Cetak" (qty)
  └─ handlePrintGroup(group, qty)           ProductionQueuePage.tsx
       ├─ validasi: printer terpilih, targetShift, 1 ≤ qty ≤ availableKanbans
       ├─ loop sebanyak qty:
       │    ├─ GET  /api/production/queue/:id/label   → data label
       │    ├─ QRCode.toCanvas (360×360, level M)     → payload Part Number
       │    ├─ createKanbanLabelPng(label, qr, '100x150')
       │    └─ POST /api/printing/spool
       │         { deviceId, png, copies: 1, queueItemId, requestId (UUID), queueItemQuantity }
       ├─ toast sukses "N kanban dikirim ke Windows Spooler"
       └─ refresh() dari QueueContext (SSE + quiet refetch)

POST /api/printing/spool (backend/src/routes/printing.ts)
  ├─ validasi pasangan queueItemId + requestId + queueItemQuantity
  ├─ cek idempotency: QueuePrintJob.idempotencyKey = requestId → replay hasil lama
  ├─ authorizePrint: leader/operator + printer aktif + area/line cocok
  ├─ transaksi:
  │    ├─ printStatus 'pending' → 'printing'
  │    ├─ hitung remainingQty = taken − printedQty
  │    ├─ QueuePrintJob.create { idempotencyKey, kanbanCount, labelQuantity, spoolStatus }
  │    └─ sukses  → printedQty = min(taken, printedQty + labelQuantity)
  │               printStatus = 'printed' | 'pending' (masih ada sisa)
  │    └─ gagal   → printStatus 'printing' → 'unknown' + failureReason
  └─ spool ke printer Windows (thermal_single, 1 copy)
```

**Single-flight:** `isPrintingRef` + `isPrinting` state mencegah klik ganda saat satu batch berjalan.

---

## 4. Pengelompokan (Grouping)

`groupedQueue` di `ProductionQueuePage.tsx`:

- **Kunci grup:** type + line + shift target + collectDate + Part Number (+ model).
- **Per grup:** `totalTaken`, `totalPrintedQty`, `totalPrintedKanbans`, `kanbanQuantity`, `availableKanbans`.
- **`getAvailableKanbans(item)`:** `printStatus === 'pending'` dan `kanbanQuantity > 0` → `ceil((taken − printedQty) / kanbanQuantity)`; selain itu 0.
- Item dengan `printStatus` `printing`/`unknown`/`printed` tidak menambah Kuanta cetak — UI memblok cetak ulang sampai status jelas.

---

## 5. Perubahan Frontend

| File | Perubahan |
|------|-----------|
| `frontend/src/pages/production/ProductionQueuePage.tsx` | Rewrite: kartu grup + input jumlah + tombol Cetak; `handlePrintGroup`; label `100x150` hardcoded; admin monitoring-only; operator on-shift bisa cetak; selector printer (`listRegisteredPrinters`, value = device id) |
| `frontend/src/components/ui/Toast.tsx` | **Baru** — provider + hook `useToast`, auto-dismiss 2–3 detik, tone success/warning/error |
| `frontend/src/App.tsx` | Bungkus app dengan `ToastProvider` |
| `frontend/src/lib/printingApi.ts` | `spoolKanbanLabel` kirim `queueItemId`, `requestId`, `queueItemQuantity` |
| `frontend/src/lib/productionApi.ts` | Label API tetap; `printProductionKanban` tidak dipakai queue page (hanya alur scan lama via `QueueContext`) |
| `frontend/src/styles/components.css` | Style toast + kartu grup |

---

## 6. Perubahan Backend

| File | Perubahan |
|------|-----------|
| `backend/src/routes/printing.ts` | `/api/printing/spool`: jalur cetak queue (idempotency, transaksi, `printStatus` state machine, `failureReason`), validasi printer aktif & sisa Kuanta |
| `backend/src/routes/production.ts` | `POST /queue/print-kanbans` = **stub 410** (rute bulk lama dimatikan, bukan endpoint cetak baru). `/queue/:id/print` (jalur produksi lama) tidak berubah |
| `backend/src/lib/queueAccess.ts` | `authorizePrint` menerima leader **dan operator**; admin tidak lagi lewat jalur cetak |

---

## 7. Database

Migrasi aditif **sudah diterapkan** (`npx prisma migrate status` → "Database schema is up to date!", kolom terverifikasi via `prisma db pull`):

`backend/prisma/migrations/20261203130000_queue_print_spool_status/migration.sql`

- `QueueItem.printStatus` — enum `QueuePrintStatus` (`pending`/`printing`/`printed`/`unknown`), default `pending`.
- `QueuePrintJob` — `kanbanCount` (default 1), `labelQuantity`, `idempotencyKey` (unique), `spoolStatus` (default `spooled`), `failureReason`.

Schema target: `public` di `postgresql://postgres:123456@localhost:5432/wpc`. Tidak ada schema trial.

---

## 8. Matriks Peran

| Role | Lihat antrean | Cetak label | Catatan |
|------|---------------|-------------|---------|
| `leader` | ✅ semua shift | ✅ | Printer selector tampil saat on-shift |
| `operator_assy/sub_assy/both` | ✅ shift sendiri | ✅ (grup shift-nya) | Callout "Mode Operator" |
| `admin` | ✅ (semua line) | ❌ | Callout "Mode pemantauan" |
| `management` | ✅ read-only | ❌ | — |

Backend tetap *authoritative* (`queueAccess.ts`); UI hanya menyembunyikan tombol.

---

## 9. Idempotensi & Keselamatan

- `requestId = crypto.randomUUID()` per label per klik → retry jaringan tidak menggandakan label atau job.
- `QueuePrintJob.idempotencyKey` unique index → replay mengembalikan hasil job lama.
- Spool tak terkonfirmasi → `printStatus = 'unknown'` → `getAvailableKanbans` = 0 → cetak ulang diblok sampai status diperiksa.
- Transaksi Prisma di sekitar mutasi `printStatus`/`printedQty`/`QueuePrintJob` → aman terhadap klik bersamaan.
- Queue item `status` produksi dan stok **tidak disentuh** jalur spool.

---

## 10. Koreksi terhadap Dokumen Sebelumnya

- `2026-12-03-kanban-queue-printing-fix.md` menyebut migrasi "belum diterapkan" — **sudah diterapkan** sekarang; ikuti statusnya di sini.
- Ringkasan sesi lama menyebut endpoint baru `POST /queue/print-kanbans` untuk cetak bulk — **tidak tepat**: rute itu stub 410. Cetak bulk terjadi di client (loop `spoolKanbanLabel`) dan history di `/api/printing/spool`.
- `directPrint.test.ts` lama mengharuskan `getPrintingSettings` — sudah diperbarui mengikuti keputusan label `100x150` hardcoded (commit `44fbfd5`).

---

## 11. Testing & Build Status

| Suite | Hasil |
|-------|-------|
| Backend `npm test` | **261/261 pass** |
| Frontend `npx tsx --test tests/*.test.ts` | **176/176 pass** |
| Backend `npm run typecheck` | ✅ |
| Frontend `npm run typecheck` | ✅ |
| Frontend `npm run build` | ✅ (~2.9 s) |

Perbaikan test sesi ini: 4 assertion di `frontend/tests/directPrint.test.ts` disesuaikan ke label `100x150` hardcoded.

---

## 12. Verifikasi Manual (Belum Dilakukan)

| Item | Status | Catatan |
|------|--------|---------|
| Cetak 1 grup (qty 1) → label keluar Epson L360 | ⏳ | Butuh printer fisik |
| Cetak grup qty 3 → 3 label berurutan, 3 `QueuePrintJob` | ⏳ | Cek tabel `QueuePrintJob` |
| Klik Cetak dua kali cepat → tidak ada label ganda | ⏳ | Guard `isPrintingRef` |
| `printedQty` naik, `status` produksi tetap | ⏳ | Cek `QueueItem` setelah cetak |
| `printStatus` → `printed`/`pending`, `unknown` memblok cetak ulang | ⏳ | Simulasi printer mati |
| Toast muncul dan auto-dismiss | ⏳ | 2–3 detik |
| Operator cetak grup shift-nya; admin tanpa tombol cetak | ⏳ | Login dua role |
| SSE: item lain ter-update tanpa refresh setelah cetak | ⏳ | Dua browser |

---

## 13. Data Baseline

| Tabel | Catatan |
|-------|---------|
| `QueuePrintJob` | Ada kolom baru; data lama `labelQuantity = 0`, `idempotencyKey` NULL |
| `QueueItem` | Data lama `printStatus = 'pending'` (default) — Kuanta lama tetap terhitung tersedia |
| Printer | `Epson L360` terdaftar (online) |
| `TODO_FIXES.md` | `D` unstaged — **jangan disentuh** |

---

## 14. Known Issues / Technical Debt

| Item | Dampak | Rencana |
|------|--------|---------|
| Label `100x150` hardcoded | Settings printing tidak berpengaruh ke queue page (A4 dari Settings tetap untuk test print) | Ambil kembali `settings.labelSize` bila ukuran label harus bisa diubah |
| Loop cetak client-side (1 request/label) | Batch besar = banyak request berurutan | Cukup untuk ukuran batch saat ini; endpoint bulk server-side hanya bila dibutuhkan |
| `vite.config.ts` masih menyebut port lama di komentar/konfigurasi | — | Dev server aktual 5173; jangan ubah tanpa arahan |
| `printProductionKanban` (`/queue/:id/print`) masih dipakai alur scan lama | Dua jalur cetak berbeda tujuan: produksi vs label | Jangan dipanggil dari queue page |

---

## 15. Commit History (Local, Unpushed)

| Commit | Message |
|--------|---------|
| `5fe9466` | fix: make queue Kanban printing safe (grup + spool + Toast + migrasi) |
| `35a79b6` | Scanner |
| `44fbfd5` | test: align direct print tests with hardcoded 100x150 label size |

---

## 16. Next Actions (Priority Order)

1. **Verifikasi manual E2E** (Section 12) — butuh printer fisik + dua role.
2. **Aktifkan shift handover**: assign shift operator (User Management) → set `AppSetting` key `shift-handover` value `{"enabled": true}` → uji scan → cek `targetShift`/`targetDate`.
3. Isi `KanbanPartConfig` master data saat go-live agar `kanbanQuantity` tidak fallback.
4. **Jangan push** ke GitHub — pengguna yang push.

---

## Lampiran: Perintah Cepat

```bash
# Backend test
cd C:\Users\HP ENVY\Downloads\BUILD\welding-production-control\backend && npm test

# Frontend test + typecheck + build
cd ..\frontend && npx --no-install tsx --test tests/*.test.ts && npm run -s typecheck && npm run -s build

# Status migrasi
cd ..\backend && npx prisma migrate status

# Login API
curl -X POST http://127.0.0.1:4000/api/auth/login -H "Content-Type: application/json" -d '{"identifier":"admin","password":"wpc123"}'

# Layanan aktif
# Backend  http://127.0.0.1:4000/api
# Frontend http://127.0.0.1:5173/
```
