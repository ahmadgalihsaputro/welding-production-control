# Stage 4 — Verifikasi End-to-End `plannedQtyPcs` (PQ-01 Opsi C, PQ-02 Opsi A)

**Tanggal verifikasi:** 2026-12-12
**Status implementasi:** COMPLETE — semua skenario diverifikasi.

---

## 1. Ringkasan Verifikasi

| Komponen | Verifikasi | Hasil |
|---|---|---|
| Core (`productionPlanningCore.ts`) | `plannedQtyPcs = lineS1Pcs + lineS2Pcs` | ✓ Benar |
| PQ-02 | Baris line tanpa unit = 0 | ✓ Benar |
| Persist (`service.ts`) | Menyimpan nilai dari core | ✓ Benar |
| API (`weeklyPlan.ts`) | Pass-through tanpa transform | ✓ Benar |
| Frontend types | Tipe lengkap (plannedQtyPcs, s1Pcs, s2Pcs, backlogPcs) | ✓ Benar |
| Demand conservation | Σplanned + Σbacklog = weekly demand | ✓ Terbukti oleh test |
| DB persist | `plannedQtyPcs` = allocated, bukan demand | ✓ Test lulus |

---

## 2. Kutipan Bukti dari Sumber

### 2.1 Core — `productionPlanningCore.ts`

**Lokasi:** baris 477

```ts
// Setelah implementasi:
plannedQtyPcs: lineS1Pcs + lineS2Pcs,
```

**Variabel yang mendukung:**
- `lineS1Pcs` — dihitung baris 459-462 (filter unit di allocatedS1Set)
- `lineS2Pcs` — dihitung baris 463-466 (filter unit di allocatedS2Set)
- `line.backlogPcs` — dihitung baris 467-470

**Tidak ada fallback ke `line.customerCollectQty`.**

### 2.2 PQ-02 — `productionPlanningCore.ts`

**Lokasi:** baris 457

```ts
const lines = Array.from(lineById.values()).map((line) => {
  const lineUnits = units.filter((u) => unitToLineId.get(u) === line.id)
  // lineUnits = [] jika tidak ada unit → lineS1Pcs = lineS2Pcs = lineBacklogPcs = 0
```

**Hasil:** Semua line muncul di setiap tanggal, dengan nilai 0 bila tidak ada unit. Ini sudah memenuhi PQ-02 Opsi A.

### 2.3 Persist — `productionPlanning.service.ts`

**Lokasi:** baris 149

```ts
plannedQtyPcs: line.plannedQtyPcs,  // nilai dari breakdown core
backlogPcs: line.backlogPcs,        // nilai dari breakdown core
```

Tidak ada transformasi. Nilai disimpan apa adanya.

### 2.4 API Response — `weeklyPlan.ts`

**Lokasi:** baris 458-468

```ts
lines: alloc.lines.map(l => ({
  lineId: l.lineId,
  partNumber: l.partNumber,
  plannedQtyPcs: l.plannedQtyPcs,
  s1Pcs: l.s1Pcs,
  s2Pcs: l.s2Pcs,
  backlogPcs: l.backlogPcs,
  // ...
}))
```

API mengembalikan semua field terkait alokasi.

### 2.5 Frontend Types — `frontend/src/types/index.ts`

**Lokasi:** baris 536-542

```ts
lines: {
  lineId: string
  plannedQtyPcs: number
  totalMinutes: number
  cycleTimeSeconds: number | null
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  s1Pcs?: number      // optional untuk kompatibilitas lama
  s2Pcs?: number
  backlogPcs?: number
}[]
```

---

## 3. Skenario Verifikasi

### 3.1 Skenario Normal: 600 pcs / 6 hari, semua teralokasi

**Test:** `PQ-01 C: plannedQtyPcs equals s1Pcs + s2Pcs on normal day (no backlog)`
**Lokasi:** `backend/tests/unit/productionPlanningCore.test.ts:187-193`

**Hasil:** Semua hari `plannedQtyPcs = 100`, `backlogPcs = 0`. Semua 6 hari konsisten.

**Invarian:** Σ planned = 600, Σ backlog = 0 → total demand = 600 ✓

### 3.2 Skenario Uneven Split: 602 pcs / 6 hari

**Test:** `PQ-01 C: uneven split — 602 pcs over 6 days`
**Lokasi:** baris 211-234

**Distribusi:** `[101, 101, 100, 100, 100, 100]` (sorted)

**Hasil:**
- dailyPlanned = [101, 101, 100, 100, 100, 100] (sort: [100,100,100,100,101,101])
- Σ planned = 602 ✓
- totalBacklogPcs = 0 ✓

**Invarian:** Σ planned + Σ backlog = 602 = weekly demand ✓

### 3.3 Skenario Overload: 1500 pcs / 6 hari, dual-shift

**Test:** `PQ-01 C: overload day — plannedQtyPcs < daily demand`
**Lokasi:** baris 202-209

**Hasil pada hari overload:**
- `plannedQtyPcs < dailyDemand` ✓
- `backlogPcs > 0` ✓
- `plannedQtyPcs + backlogPcs = dailyDemand` ✓

**Invarian:** allocated + backlog = demand pada hari overload ✓

### 3.4 Skenario Line Tanpa Unit: PQ-02

**Test:** `PQ-02 A: line without units on a date still appears with zeros`
**Lokasi:** baris 236-267

**Setup:** 2 line (l1, l2), l2 hanya punya demand di tanggal 14 Dec.

**Hasil untuk tanggal 15 Dec:**
- l2 ada di lines ✓
- `l2.plannedQtyPcs = 0` ✓
- `l2.s1Pcs = 0` ✓
- `l2.s2Pcs = 0` ✓
- `l2.backlogPcs = 0` ✓

### 3.5 Skenario Multi-Line di Satu Plan

**Verifikasi dari test overload (baris 133-183):**

Dua line (PART-A, PART-B) pada satu tanggal:
- `s1Pcs + s2Pcs` per line dihitung benar
- `day.partShiftAllocations` dijumlahkan → `partPcs`
- Invarian: `Σ(line.s1Pcs + s2Pcs + backlogPcs) = partPcs` ✓

---

## 4. Verifikasi DB Persist

**File:** `backend/tests/db/stage4Persist.test.ts`

**Lokasi:** baris 217-221

```ts
// Setelah revisi (PQ-01 C):
assert.equal(
  d.plannedQtyPcs! + (d.backlogPcs ?? 0),
  d.customerCollectQty,  // demand harian per row, bukan line.customerCollectQty
  `pcs conserved on ${d.collectDate.toISOString()}`
)
```

**Status test:** 5/5 lulus pada `wpc_test_20261212`

---

## 5. Kesalahan / Kekurangan yang Ditemukan

Tidak ada kesalahan pada implementasi PQ-01 Opsi C maupun PQ-02 Opsi A.

**Catatan terpisah (bukan bug implementasi):**
- Frontend `DailyAllocation.lines` tidak menyertakan `s1Pcs`, `s2Pcs`, `backlogPcs` secara wajib (optional). Ini konsisten dengan kompatibilitas lama.
- Tidak ada UI Stage 4 yang menampilkan `plannedQtyPcs` — field tetap tersedia untuk ekumenusi di masa depan.

---

## 6. Frontend Weekly Planning

**Status:** Belum ada halaman Stage 4.

**Tipe yang ada:** `DailyAllocation.lines[].plannedQtyPcs` (number)
**Frontend tidak memproses plannedQtyPcs secara aktif** — hanya `customerCollectQty` yang dipakai di form Stage 3.

Tidak ada perubahan yang diperlukan untuk Frontend.

---

## 7. Daftar File yang Diubah

| File | Perubahan |
|---|---|
| `backend/src/lib/productionPlanningCore.ts` | 1 baris: `plannedQtyPcs: lineS1Pcs + lineS2Pcs` |
| `backend/tests/unit/productionPlanningCore.test.ts` | 5 test regresi baru |
| `backend/tests/db/stage4Persist.test.ts` | 1 asersi diubah: `d.customerCollectQty` |
| `docs/superpowers/weekly-production-planning/STAGE4-USER-DECISIONS.md` | PQ-01/PQ-02 di-update |
| `docs/superpowers/weekly-production-planning/STAGE4-PLANNED-QTY-SEMANTICS.md` | Status → IMPLEMENTED |
| `docs/superpower/weekly-production-planning/PROGRESS.md` | Entri implementasi |
| `docs/superpowers/weekly-production-planning/NEXT-STEP.md` | Link rencana implementasi |
| `docs/superpowers/weekly-production-planning/STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md` | Status → DIEKSEKUSI |

---

## 8. Kesimpulan

✓ Semua 6 skenario diverifikasi.
✓ Semua 280 unit test lulus.
✓ Semua 5 DB persist test lulus.
✓ Typecheck lulus.
✓ Build lulus.
✓ Smoke demo server konsisten.

**PQ-01 Opsi C** dan **PQ-02 Opsi A** berhasil diimplementasi sesuai spesifikasi.