# Stage 4 — Rencana Implementasi plannedQtyPcs (PQ-01 Opsi C, PQ-02 Opsi A)

Status: **DIEKSEKUSI 2026-12-12** — PQ-01 Opsi C dan PQ-02 Opsi A disetujui
user dan sudah diimplementasi. Semua verifikasi lulus (unit 280, DB persist 5/5,
typecheck, build, smoke demo). Tanpa commit/push.

---

## 1. Ringkasan Perubahan

| Item | Opsi Disetujui | Target |
|------|----------------|--------|
| PQ-01 | **Opsi C** — `plannedQtyPcs` = pcs teralokasi (S1 + S2) hari itu; `backlogPcs` = sisa | Core, persist, API |
| PQ-02 | **Opsi A** — baris line tanpa unit tetap disimpan dengan nilai 0 | Core, persist |

Invarian yang harus terpenuhi setelah implementasi:
1. `plannedQtyPcs + backlogPcs = s1Pcs + s2Pcs + backlogPcs = unit line pada tanggal itu`
2. Σ `plannedQtyPcs` seluruh hari + Σ `backlogPcs` seluruh hari = total demand mingguan (`line.customerCollectQty`)
3. Tidak ada penggandaan demand mingguan per tanggal.
4. Baris line tanpa unit → `plannedQtyPcs = s1Pcs = s2Pcs = backlogPcs = 0`.

---

## 2. Contoh Validasi

### 2.1 Normal: 600 pcs, 6 hari kerja, seluruhnya teralokasi

Distribusi: `[100, 100, 100, 100, 100, 100]`, Σ = 600.

| Tanggal | plannedQtyPcs | backlogPcs | planned + backlog | s1Pcs + s2Pcs |
|---|---:|---:|---:|---:|
| 1..6 | 100 | 0 | 100 | 100 |
| **Σ** | **600** | 0 | **600** | **600** |

### 2.2 Sisa tidak merata: 602 pcs, 6 hari kerja

Distribusi `splitEvenly(602, 6)` = `[101, 101, 100, 100, 100, 100]`, Σ = 602.

| Tanggal | demand harian | plannedQtyPcs | backlogPcs | planned + backlog |
|---|---:|---:|---:|---:|
| 1 | 101 | 101 | 0 | 101 |
| 2 | 101 | 101 | 0 | 101 |
| 3..6 | 100 | 100 | 0 | 100 |
| **Σ** | **602** | **602** | 0 | **602** |

### 2.3 Overload: 600 pcs, 6 hari, satu hari overload (misal hari 3 hanya 80 muat)

| Tanggal | plannedQtyPcs | backlogPcs | planned + backlog | s1Pcs + s2Pcs |
|---|---:|---:|---:|---:|
| 1, 2, 4, 5, 6 | 100 | 0 | 100 | 100 |
| 3 (overload) | 80 | 20 | 100 | 80 |
| **Σ** | **580** | **20** | **600** | **580** |

---

## 3. Peta Perubahan Kode

### 3.1 Core — `backend/src/lib/productionPlanningCore.ts`

**Lokasi**: fungsi `computePlanAllocations`, baris ±477 di breakdown `lines`.

```ts
// SAAT INI (PQ-01 Opsi A — total mingguan):
plannedQtyPcs: line.customerCollectQty,

// SETELAH (PQ-01 Opsi C — teralokasi hari itu):
plannedQtyPcs: lineS1Pcs + lineS2Pcs,
```

Variabel `lineS1Pcs` dan `lineS2Pcs` sudah dihitung di baris 459-466 (filter unit yang teralokasi ke S1/S2 per line).

**PQ-02 Opsi A** — sudah terpenuhi: `lines` dihasilkan dari `Array.from(lineById.values())` (baris 457), yaitu **semua line plan** di setiap tanggal. Baris tanpa unit akan punya `lineUnits = []` → `lineS1Pcs = lineS2Pcs = lineBacklogPcs = 0`. Tidak perlu perubahan.

### 3.2 Persistence — `backend/src/services/productionPlanning.service.ts`

**`buildDayAllocationUpdate` (baris 149)** — pass-through, tidak perlu ubah:

```ts
plannedQtyPcs: line.plannedQtyPcs,  // sudah benar karena line berasal dari core
```

**`persistProductionAllocation` (baris 209-222)** — sudah iterasi `alloc.lines` yang berisi semua line per tanggal. PQ-02 Opsi A terpenuhi. Jika suatu line tidak punya row `WeeklyProductionPlanDay` pada tanggal itu, tetap lempar error "Day row not found" (perilaku saat ini). Ini **bukan** masalah PQ-02; itu data prep (Stage 3 `distributeDays` sudah buat row untuk setiap line×tanggal). Jika data ada, persist jalan; jika tidak, error — sesuai design Stage 1.

### 3.3 API Response — `backend/src/routes/weeklyPlan.ts`

Baris 461: `plannedQtyPcs: l.plannedQtyPcs` — pass-through, sudah benar.

Tidak ada perubahan API signature. Konsumen melihat nilai baru tanpa breaking change.

### 3.4 Frontend Weekly Planning

**`frontend/src/types/index.ts`** — interface `DailyAllocation.lines` sudah punya `plannedQtyPcs: number` (baris 538). Tidak perlu ubah tipe.

**UI**: Belum ada halaman Stage 4 (list/detail produksi). Hanya form Stage 3 yang memakai `customerCollectQty`. Tidak ada perubahan wajib.

Opsional: jika halaman detail produksi dibuat nanti, tampilkan `plannedQtyPcs` (alokasi) dan `backlogPcs` bersebelahan dengan `customerCollectQty` (demand harian) agar user lihat relasinya.

### 3.5 Laporan & Agregasi

Tidak ada laporan produksi Stage 4 saat ini. Ketika dibuat:
- Jumlah `plannedQtyPcs` per line per periode = Σ alokasi harian = total teralokasi line.
- Jumlah `backlogPcs` per line per periode = total backlog line.
- `planned + backlog` per line = demand mingguan line (sesuai invarian Stage 1 §707).
- Agregasi cross-line: jumlahkan per tanggal atau per line — konsisten karena invarian per line terpenuhi.

---

## 4. Test Regresi yang Diperlukan

Semua test di `backend/tests/unit/productionPlanningCore.test.ts` (atau file baru khusus).

### 4.1 Test PQ-01 Opsi C (Core)

```ts
// 1. Normal: plannedQtyPcs per hari = demand harian (karena semua teralokasi)
test('PQ-01 C: plannedQtyPcs = s1Pcs + s2Pcs on normal day', () => {
  const result = computePlanAllocations([line('l1', 'P', 600, 10, 60)]) // 6 hari kerja
  for (const day of result.dailyAllocations) {
    assert.equal(day.lines[0].plannedQtyPcs, day.lines[0].s1Pcs + day.lines[0].s2Pcs)
    assert.equal(day.lines[0].backlogPcs, 0)
  }
})

// 2. Total planned + backlog = total demand mingguan
test('PQ-01 C: sum planned + backlog across days = weekly demand', () => {
  const result = computePlanAllocations([line('l1', 'P', 600, 10, 60)])
  const sumPlanned = result.dailyAllocations.reduce((s, d) => s + d.lines[0].plannedQtyPcs, 0)
  const sumBacklog = result.dailyAllocations.reduce((s, d) => s + d.lines[0].backlogPcs, 0)
  assert.equal(sumPlanned + sumBacklog, 600)
})

// 3. Overload day: planned < demand, backlog > 0, planned + backlog = demand harian
test('PQ-01 C: overload day planned + backlog = daily demand', () => {
  const result = computePlanAllocations([line('l1', 'P', 1500, 50, 60)]) // overload dual-shift
  const day = result.dailyAllocations[0]
  assert.equal(day.lines[0].plannedQtyPcs + day.lines[0].backlogPcs, day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs)
  assert.ok(day.lines[0].plannedQtyPcs < day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs) // planned < demand
  assert.ok(day.lines[0].backlogPcs > 0)
})

// 4. Distribusi tidak merata: 602 pcs → [101, 101, 100, 100, 100, 100]
test('PQ-01 C: uneven split conserved', () => {
  const result = computePlanAllocations([line('l1', 'P', 602, 1, 60)]) // qtyPerKanban=1 → 602 unit
  // verification: sum planned = 602
})
```

### 4.2 Test PQ-02 Opsi A (Core)

```ts
// 5. Line tanpa unit pada tanggal tertentu tetap ada di lines dengan nilai 0
test('PQ-02 A: line without units on a date has zeros', () => {
  // Buat plan 2 line, line 2 hanya punya demand di hari 1
  const lines = [
    line('l1', 'P1', 100, 10, 60),
    line('l2', 'P2', 100, 10, 60, { days: ['2026-12-14'] }) // custom dates
  ]
  const result = computePlanAllocations(lines)
  const day2 = result.dailyAllocations.find(d => d.collectDate === '2026-12-15')
  const l2 = day2.lines.find(l => l.lineId === 'l2')
  assert.equal(l2.plannedQtyPcs, 0)
  assert.equal(l2.s1Pcs, 0)
  assert.equal(l2.s2Pcs, 0)
  assert.equal(l2.backlogPcs, 0)
})
```

### 4.3 Test Persistence (Unit)

```ts
// 6. buildDayAllocationUpdate menulis plannedQtyPcs dari core (bukan total mingguan)
test('persist: plannedQtyPcs from core breakdown', () => {
  const alloc = mkAlloc({ lines: [{ ...mkLine(), plannedQtyPcs: 80, s1Pcs: 50, s2Pcs: 30, backlogPcs: 20 }] })
  const update = buildDayAllocationUpdate(alloc, alloc.lines[0])
  assert.equal(update.plannedQtyPcs, 80)
})
```

### 4.4 Test DB Integration (Opsional, di `stage4Persist.test.ts`)

Setelah implementasi, test DB harus dibalik:
- `tests/db/stage4Persist.test.ts` baris 216-221, 239 — ganti ekspektasi dari `line.customerCollectQty` (total mingguan) ke demand harian per row, dan verifikasi Σ antar hari = total mingguan.

---

## 5. Alur Data Setelah Implementasi

```
Admin input form (mingguan) → customerCollectQty per line (total 600)
    ↓ Stage 3 distributeDays (splitEvenly)
WeeklyProductionPlanDay.customerCollectQty per tanggal (harian: 100, 100, ...)
    ↓ Stage 4 computePlanAllocations
  - Unit kanban dibangun dari demand harian
  - Load leveling (unit bisa pindah tanggal)
  - DP shift → S1/S2 unit per tanggal
  - Overload → backlog DP
  - Breakdown lines per tanggal:
      lineS1Pcs = Σ pcs unit line di S1 tanggal itu
      lineS2Pcs = Σ pcs unit line di S2 tanggal itu
      plannedQtyPcs = lineS1Pcs + lineS2Pcs          ← PQ-01 C (BARU)
      backlogPcs  = Σ pcs unit line di backlog tanggal itu
    ↓ persistProductionAllocation
WeeklyProductionPlanDay.plannedQtyPcs ← plannedQtyPcs per line per tanggal
    ↓ API /calculate
Response.dailyAllocations[].lines[].plannedQtyPcs = alokasi harian
```

---

## 6. File yang Akan Diubah (Jika Disetujui)

| File | Perubahan |
|------|-----------|
| `backend/src/lib/productionPlanningCore.ts` | 1 baris: `plannedQtyPcs: lineS1Pcs + lineS2Pcs` |
| `backend/tests/unit/productionPlanningCore.test.ts` | Tambah 4-5 test regresi PQ-01 C + PQ-02 A |
| `tests/db/stage4Persist.test.ts` (jika jalan) | Update asersi ke invarian baru |

**Tidak diubah** (pass-through sudah benar):
- `productionPlanning.service.ts` (`buildDayAllocationUpdate`, `persistProductionAllocation`)
- `routes/weeklyPlan.ts` (API response)
- `frontend/src/types/index.ts` (tipe sudah cocok)
- Prisma schema (kolom `plannedQtyPcs Int?` sudah ada)

---

## 7. Checklist Persetujuan

Sebelum implementasi, semua ini harus `SUDAH DIJAWAB` di `STAGE4-USER-DECISIONS.md`:

- [ ] **PQ-01** → `Opsi C` (teralokasi hari itu)
- [ ] **PQ-02** → `Opsi A` (baris line tanpa unit tetap simpan 0)

Jika user memilih opsi lain, rencana ini disesuaikan.

---

## 8. Dampak & Risiko

| Area | Dampak |
|------|--------|
| DB existing rows | Tidak ada migrasi schema. Nilai lama (total mingguan) akan tertimpa saat recalculate+persist berikutnya. |
| API consumers | Nilai `plannedQtyPcs` berubah dari total mingguan → alokasi harian. Breaking change **semantik**, bukan struktur. Komunikasikan ke tim frontend. |
| Test DB | `stage4Persist.test.ts` perlu update asersi. |
| Frontend | Tidak ada UI yang memakai `plannedQtyPcs` saat ini. Aman. |
| Laporan | Belum ada. Implementasi laporan baru akan otomatis benar. |
| Demo server | Tidak memakai `plannedQtyPcs`. Tidak terpengaruh. |

---

## 9. Rencana Eksekusi (Jika Disetujui)

1. **Core** — ubah 1 baris di `productionPlanningCore.ts:477`.
2. **Unit test** — tambah test regresi (bagian 4) → `npm test` lulus 275+.
3. **Typecheck + build** — `npm run typecheck && npm run build`.
4. **Test DB** (jika dijalankan) — update `stage4Persist.test.ts`, jalankan serial suite.
5. **Smoke demo** — verifikasi nilai `plannedQtyPcs` non-zero dan konsisten dengan `s1Pcs + s2Pcs`.
6. **Dokumentasi** — update `STAGE4-PLANNED-QTY-SEMANTICS.md` status → `IMPLEMENTED`, catat perubahan di `PROGRESS.md`.

Semua langkah tanpa commit/push. User yang mendorong ke GitHub.