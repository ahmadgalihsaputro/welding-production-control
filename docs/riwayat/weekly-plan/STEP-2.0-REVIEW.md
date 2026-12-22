# Stage 2 — Stock Baseline: STEP 2.0 Review Report

Tanggal: 2026-12-11

> **Status implementasi:** selesai. Temuan review di dokumen ini sudah ditindaklanjuti
> di `backend/src/routes/inventory.ts`, `backend/tests/stockAdjustment.test.ts`,
> `frontend/src/lib/inventoryApi.ts`, dan `frontend/src/pages/inventory/StockBaselinePage.tsx`.
> Lihat [CHANGELOG.md](./CHANGELOG.md#2026-12-11--stage-2).

## 1. Ringkasan Implementasi Saat Ini

### Backend - Endpoint Adjustment (`POST /api/inventory/adjustment`)
**File**: `backend/src/routes/inventory.ts` (baris 111-166)

```typescript
router.post(
  '/adjustment',
  requireRole('admin', 'leader'),  // ❌ MASALAH: Leader masih diizinkan
  async (req: AuthenticatedRequest, res, next) => { ... }
)
```

**Mekanisme**:
- Input: `partNumber`, `newStore` (target absolut), `qty` (delta), `reason`, `location`
- Row locking: `SELECT ... FOR UPDATE` pada `StockItem.store`
- Delta dihitung: `newStore - currentStore` ATAU `qty` langsung
- Transaksi: `applyStockMovement` (atomic, creates LedgerEntry)
- Audit: `AuditLog.create` dengan title/detail
- Response: movement result atau 400 jika tidak ada perubahan

### Backend - Stock Movement Logic
**File**: `backend/src/lib/stock.ts` (baris 19-56)

`applyStockMovement(tx, input)`:
- `updateMany` dengan `where: { partNumber, store: { gte: -delta } }` untuk delta negatif
- `increment: delta` pada `store`
- Update status via `stockStatus(store, safetyStock, maxStore)`
- Create `LedgerEntry` dengan: `partNumber`, `type`, `qty`, `balance`, `location`, `reference`, `user`
- Return `{ stock, ledger }`

### Frontend API
**File**: `frontend/src/lib/inventoryApi.ts` (baris 89-99)

```typescript
export function adjustStock(input: {
  partNumber: string
  newStore: number
  reason: string
  location?: string
}) {
  return api.post('/inventory/adjustment', input)
}
```

### Frontend UI - Existing Pages
| Page | Fungsi | Catatan |
|---|---|---|
| `StockOverviewPage` | Tampilkan stok per PN (store, buffer, safety, max, status) | Read-only |
| `StockLedgerPage` | Riwayat mutasi stok (filter type, search) | Read-only |
| `StockPolicyPage` | Master Data: packaging, maxStore, safetyStock, location | **Bukan** adjustment fisik |
| `ProductionBufferPage` | Buffer item pending/store | Terpisah dari stock adjustment |

**Tidak ada halaman UI untuk Stock Baseline / Stock Adjustment fisik.**

---

## 2. Gap Analysis vs Requirements Stage 2

| Requirement | Current | Gap | Action |
|---|---|---|---|
| Admin-only adjustment | `requireRole('admin', 'leader')` | Leader masih bisa | Fix middleware |
| Physical count input (Admin) | Tidak ada UI | Perlu halaman baru | Buat `StockBaselinePage` |
| `adjustmentQty = physical - system` | Backend pakai `newStore` absolut | Sudah mendukung logika ini | Reuse backend, tambah UI kalkulasi |
| Ledger + Audit trail | ✅ Sudah ada via `applyStockMovement` | Sudah memenuhi | Tidak perlu ubah |
| Idempotency | ❌ Tidak ada idempotency key | Duplicate request bisa ganda | Tambah idempotency key |
| Negative stock prevention | ✅ `updateMany` dengan `gte` check | Sudah aman | Tidak perlu ubah |
| Buffer 4 jam separation | ❌ `StockItem.buffer` = 0, tidak dipakai | Jangan campur | Dokumentasi saja, jangan ubah |
| No migration needed | Schema sudah punya `store`, `buffer`, `safetyStock`, `maxStore`, `LedgerEntry` | ✅ Sudah lengkap | Tidak perlu migration |

---

## 3. Rencana Implementasi

### File yang akan diubah/dibuat

#### Backend
1. **`backend/src/routes/inventory.ts`**
   - Ubah `requireRole('admin', 'leader')` → `requireRole('admin')`
   - Tambah idempotency key support (opsional: header `Idempotency-Key`)
   - Validasi: `newStore` tidak boleh negatif (sudah `nonnegative` di schema)
   - Validasi: `qty` tidak boleh bikin store negatif (sudah di `applyStockMovement`)

2. **`backend/src/lib/stock.ts`** - *Tidak perlu diubah, sudah benar*

3. **Test baru**: `backend/tests/stockAdjustment.test.ts`
   - Admin berhasil adjustment positif/negatif
   - Leader ditolak (403)
   - Duplicate idempotency key tidak ganda
   - Stok tidak cukup ditolak
   - AuditLog dan LedgerEntry terbuat

#### Frontend
1. **Halaman baru**: `frontend/src/pages/inventory/StockBaselinePage.tsx`
   - Tabel Stock Item (PN, kategori, lokasi, store sistem, buffer, safety, max)
   - Input kolom "Hasil Hitung Fisik"
   - Kalkulasi otomatis: Adjustment = Fisik - Store
   - Preview saldo akhir
   - Field "Alasan/Keterangan" (wajib)
   - Tombol "Simpan Baseline" → call `adjustStock`
   - Loading/error/success state
   - Theme orange WPC

2. **Routing**: Tambah route di `App.tsx` atau router config

3. **Navigasi**: Tambah menu "Stock Baseline" di sidebar inventory (hanya Admin)

---

## 4. Dampak

| Area | Dampak |
|---|---|
| **Database** | Tidak ada migration. Schema sudah lengkap (`StockItem`, `LedgerEntry`, `AuditLog`). |
| **Backend** | Minimal: 1 line change di permission + idempotency key (opsional). Logic `applyStockMovement` reuse 100%. |
| **Frontend** | Baru: 1 halaman baru + routing + nav. Reuse `inventoryApi.adjustStock`. |
| **Test** | Unit test backend baru untuk permission, idempotency, edge cases. |

---

## 5. Blocker / Keputusan yang Diperlukan

1. **Idempotency Key**: Apakah pakai header `Idempotency-Key` (standar) atau body field? Rekomendasi: header.
2. **Nama Halaman**: "Stock Baseline" atau "Stock Adjustment" atau "Stok Fisik"? Rekomendasi: "Stock Baseline" untuk konteks inisialisasi.
3. **Filter**: Apakah halaman menampilkan semua PN atau hanya Assy? Rekomendasi: semua, filter kategori.
4. **Concurrent Adjustment**: Row lock `FOR UPDATE` sudah ada. Idempotency key mencegah double submit dari UI.

---

## 6. Langkah Selanjutnya

Mulai **STEP 2.1 — Implementasi Backend**:
1. Fix permission `requireRole('admin')` di `inventory.ts`
2. Tambah idempotency key support
3. Tulis test backend
4. Jalankan test

Lalu **STEP 2.2 — Implementasi Frontend**.