# Stage 4 — Production Planning Engine Design

**Tanggal:** 2026-12-11  
**Status:** Implementasi algoritma selesai + tervalidasi independen (2026-12-12). Persistence dan UI belum.

---

## 1. Ringkasan Eksekusi

### Master Data yang Ditemukan

| Item | Status | Catatan |
|------|--------|---------|
| Parts Robot G Assy | 5 aktif | Semua `cycleTime: null` |
| Kanban Part Config | lengkap | Kuantitas: 39, 39, 35, 25, 25 pcs |
| ShiftConfig S1 | ada | `maxOvertimeMinutes: 9` ← **BUG** harus 200 |
| ShiftConfig S2 | ada | `maxOvertimeMinutes: 150` ✅ |
| Production Calendar | null | Route `getCalendar()` menggunakan default `[1,2,3,4,5,6]` |

### Apa yang Sudah Ada (Stage 3 Complete)

**Route `POST /api/weekly-plan`**:
- Validasi part eligibility (Robot G Assy aktif)
- `collectDatesInPeriod()` - hitung tanggal kerja dari calendar
- `distributeDays()` - distribusi customer collect ke hari kerja, sisa ke awal tanggal
- Buat `WeeklyProductionPlan` dengan status `draft`
- Buat `WeeklyProductionPlanLine` dan `WeeklyProductionPlanDay`

**Schema Stage 3** sudah ada di migration `20261211042903_add_weekly_production_plan`:
- `WeeklyProductionPlan`: id, planNumber, revision, period, workingDays, status, notes, cancel fields
- `WeeklyProductionPlanLine`: planId, partNumber, model, line, customerCollectQty, qtyPerKanban, kanbanRequired, cycleTimeSeconds (nullable), masterDataStatus
- `WeeklyProductionPlanDay`: id, lineId, collectDate, customerCollectQty, plannedKanban, partialPcs, cumulativeQty

### Blockers yang Perlu Keputusan Pengguna

| Kode | Masalah | Dampak pada Stage 4 |
|------|---------|---------------------|
| A-02 | Buffer 4 jam tidak terdefinisi | `availableStockPcs` tidak bisa dihitung dengan akurat |
| A-06 | Offset tanggal produksi tidak final | `productionDate` tidak bisa ditentukan otomatis |
| A-08 | Efisiensi 85% tidak diketahui | `cycleTime` tidak boleh diisi angka perkiraan |

---

## 2. Gap Analisis Schema

### Perbedaan dari STAGE-1-BUSINESS-RULES.md

Schema Stage 3 (migration) vs Stage 1 design (lines 818-896) tidak konsisten.

**Fields yang HARUS ada di WeeklyProductionPlan (Stage 1):**
```prisma
planNumber         String
revision           Int      @default(1)
periodStart        DateTime @db.Date
periodEnd          DateTime @db.Date
productionStart    DateTime @db.Date    ← MISSING
productionEnd      DateTime @db.Date    ← MISSING
workingDays        Int
status             String
previousRevisionId String? @unique
hasOverload        Boolean @default(false)  ← MISSING
notes              String?
cancelReason       String?
cancelledAt        DateTime?
cancelledByName    String?
createdById        String?
createdByName      String?
approvedById       String? ← MISSING
approvedAt         DateTime? ← MISSING
releasedById       String? ← MISSING
releasedAt         DateTime? ← MISSING
```

**Fields yang HARUS ada di WeeklyProductionPlanLine (Stage 1):**
```prisma
partNumber             String
model                  String
line                   String
customerCollectQty     Int
availableStockPcs      Int       ← MISSING (A-02 blocker)
safetyStockPcs         Int       ← MISSING
netRequirementPcs      Int       ← MISSING
qtyPerKanban           Int
qtyPerKanbanSource     String
kanbanRequired         Int
remainderPcs           Int
cycleTimeSeconds       Float?
cycleTimeUnit          String    @default("seconds_per_piece")
totalProductionSeconds Float?   ← MISSING (Stage 4)
totalProductionMinutes Float?   ← MISSING (Stage 4)
masterDataStatus       String
masterDataIssues       Json?
```

**Fields yang HARUS ada di WeeklyProductionPlanDay (Stage 1):**
```prisma
id                       String @id @default(cuid())
lineId                   String
collectDate              DateTime @db.Date
customerCollectQty       Int
plannedKanban            Int
partialPcs               Int @default(0)
cumulativeQty            Int
productionDate           DateTime @db.Date    ← MISSING
targetShift              Int                   ← MISSING
plannedQtyPcs            Int                   ← MISSING
allocationStatus         String              ← MISSING
normalMinutes            Int                   ← MISSING
overtimeMinutes          Int                   ← MISSING
normalSpareMinutes       Int                   ← MISSING
overtimeSpareMinutes     Int                   ← MISSING
totalSpareMinutes        Int                   ← MISSING
overloadMinutes          Int @default(0)      ← MISSING
backlogPcs               Int @default(0)       ← MISSING
releaseKey               String? @unique
releasedAt               DateTime?
```

**Kesimpulan**: Schema Stage 3 hanya punya ~50% dari fields yang dibutuhkan Stage 4.

---

## 3. Input Engine

### 3.1 Data Masuk (Sudah Ada)

```
WeeklyProductionPlan (draft status)
├── WeeklyProductionPlanLine[] (per part)
│   ├── partNumber, customerCollectQty
│   └── cycleTimeSeconds (nullable)
└── collectDates[] (dari ProductionCalendar)
```

### 3.2 Kalender Produksi (Sudah Ada)

Route `getCalendar()` mengembalikan default `{ workdays: [1,2,3,4,5,6], holidays: [] }` bila `production-calendar` tidak ada.

---

## 4. Output Engine

### 4.1 Daily Production Allocation (Yang Perlu Dibuat)

Setiap `WeeklyProductionPlanDay` akan diisi oleh engine:

| Field | Tipe | Keterangan |
|-------|------|------------|
| `productionDate` | Date | Tanggal produksi (bisa sama dengan collectDate sampai A-06 ditentukan) |
| `targetShift` | 1 \| 2 | Target shift allocation |
| `plannedQtyPcs` | Int | Jumlah pcs yang direncanakan |
| `plannedKanban` | Int | Jumlah kanban utuh |
| `partialPcs` | Int | Pcs parsial (0 atau < qtyPerKanban) |
| `allocationStatus` | string | OK \| MASTER_DATA_MISSING \| OVERLOAD \| KANBAN_FORCED_OVERTIME |
| `normalMinutes` | Int | menit normal yang digunakan |
| `overtimeMinutes` | Int | menit overtime yang digunakan |
| `normalSpareMinutes` | Int | sisa kapasitas normal |
| `overtimeSpareMinutes` | Int | sisa kapasitas overtime |
| `totalSpareMinutes` | Int | sisa kapasitas maksimum |
| `overloadMinutes` | Int | menit yang melebihi kapasitas |
| `backlogPcs` | Int | pcs yang tidak teralokasi |

### 4.2 Perhitungan Spare Kapasitas (dari Stage 1)

```typescript
// Kapasitas shift (Stage 1 tabel 102-106)
S1_NORMAL = 480, S1_OVERTIME = 200, S1_MAX = 680
S2_NORMAL = 420, S2_OVERTIME = 150, S2_MAX = 570

// Untuk satu tanggal dengan beban M menit:
normalUsedMinutes   = min(beban, 480/420)
normalSpareMinutes  = 480/420 - normalUsedMinutes
overtimeUsedMinutes = max(0, beban - 480/420)
overtimeSpareMinutes = 200/150 - overtimeUsedMinutes
totalSpareMinutes   = 680/570 - beban
overloadMinutes     = max(0, beban - 680/570)
```

---

## 5. Algoritma Utama

### 5.1 Flow Perhitungan (dari STAGE-1-BUSINESS-RULES.md bagian 10)

```
1. Hitung demand mingguan per part       : netRequirementPcs(part)
2. Konversi ke unit kanban utuh + parsial per part
3. Bagi unit per part ke tanggal feasible (deadline + calendar)
4. Hitung M(date) = jumlah menit seluruh part pada tanggal itu
5. Tentukan shift aktif pada tanggal itu
6. Kapasitas tanggal = kapasitas shift aktif; hari non-working = 0
7. Alokasikan unit ke shift; hitung overload/backlog per tanggal
8. Jumlahkan hasil harian menjadi laporan mingguan
```

### 5.2 Shift Balancing Formulas (dari Stage 1 bagian 11)

#### Fase Normal (M <= 900)
```text
Jika M >= 60:
  targetS1 = (M + 60) / 2
  targetS2 = (M - 60) / 2

Jika M < 60:
  targetS1 = M
  targetS2 = 0
```

#### Fase Overtime (900 < M <= 1250)
```text
R = M - 900
Jika R <= 50:
  OT1 = R, OT2 = 0
Jika R > 50:
  OT1 = (R + 50) / 2
  OT2 = (R - 50) / 2

S1 = 480 + OT1  (maks 680)
S2 = 420 + OT2  (maks 570)
```

#### Fase Overload (M > 1250)
```text
S1 = 680, S2 = 570
overloadMinutes = M - 1250
```

### 5.3 Subset-Sum untuk Kanban Selection

Untuk setiap tanggal, pilih kombinasi kanban yang mendekati target waktu:

**Input**: semua unit kanban (full + parsial) untuk tanggal tersebut

**DP**: `reachable[minutes] = daftar unit yang mencapai menit tersebut`

**Output**: kombinasi dengan cost fase terendah (sisa normal/overtime seimbang)

### 5.4 Load Leveling (dari Stage 1 bagian 10.3)

Jika selisih beban harian > 1 unit kanban terbesar:
- Pindahkan kanban utuh dari hari berat ke hari ringan
- Cek kembali kapasitas dan deadline

### 5.5 Kanban Selection Algorithm (dari Stage 1 bagian 12)

**Kondisi**: Cycle time masih `null` untuk semua parts.

**Penanganan**: Baris dengan `cycleTime: null` diberi status `MASTER_DATA_MISSING`. Calculate tetap bisa dilakukan, tetapi:
- `totalProductionMinutes` = null
- `allocationStatus` = `MASTER_DATA_MISSING`
- Baris tetap muncul di UI dengan warning

**Catatan**: Stage 4 tidak memasangkan cycle time dengan angka perkiraan. Ini tetap blocker sampai A-08 dijawab.

---

## 6. Dependencies pada Keputusan Pengguna

### 6.1 A-02 — Buffer 4 Jam
**Status:** Blocker — Stage 2 menunggu jawapan

**Field yang terpengaruh:**
- `availableStockPcs` (belum ada di schema Stage 3)
- Formula: `store - safetyStock - buffer` atau lainnya

**Tindakan Stage 4:**
- Set `availableStockPcs = null` sampai formula final
- Tandai warning `BUFFER_NOT_CONFIGURED` di output

### 6.2 A-06 — Production Date Offset
**Status:** Proposed — "satu hari kerja sebelum customer collect"

**Field yang terpengaruh:**
- `productionDate` di WeeklyProductionPlanDay

**Tindakan Stage 4 (sampai diterima):**
- Default: `productionDate = collectDate` (tanpa offset)
- Admin dapat manual set productionDate bila perlu
- Dokumentasikan bahwa offset tidak otomatis diterapkan

### 6.3 A-08 — Efisiensi 85%
**Status:** Menunggu konfirmasi

**Field yang terpengaruh:**
- `cycleTimeSeconds` di WeeklyProductionPlanLine

**Tindakan Stage 4:**
- Gunakan `ProductionPart.cycleTime` langsung tanpa dikalikan 0.85
- Jika cycleTime null → `MASTER_DATA_MISSING`
- Jangan membuat nilai default

---

## 7. Rencana File yang Akan Dibuat

### Backend

| File | Lokasi | Fungsi |
|------|--------|--------|
| `src/services/productionPlanning.service.ts` | Backend service utama | Semua perhitungan inti |
| `src/routes/weeklyPlan.ts` | Tambah endpoint `/calculate` | POST /api/weekly-plan/:id/calculate |
| `backend/tests/unit/productionPlanning.test.ts` | Unit tests golden | 28 test cases (lihat bagian 8) |

### Frontend

| File | Lokasi | Fungsi |
|------|--------|--------|
| `src/lib/weeklyPlanApi.ts` | API client | GET calculate results |
| `src/pages/production/WeeklyPlanFormPage.tsx` | Tambah tombol calculate | UI hasil kalkulasi |
| `src/pages/production/WeeklyPlanResultPage.tsx` | Buat baru | Tampilan matriks harian × shift |

---

## 8. Rencana Testing

### Unit Tests (Golden Tests)

| # | Kasus | Input | Expected Output |
|---|-------|-------|-----------------|
| 1 | Normal workload | M = 200 menit | S1=130, S2=70, spare=350/350 |
| 2 | M kurang dari 60 | M = 40 menit | S1=40, S2=0, spare=440/420 |
| 3 | Overtime R <= 50 | M = 950 menit | R=50, OT1=50, OT2=0 |
| 4 | Overtime R > 50 | M = 1.000 menit | OT1=75, OT2=25 |
| 5 | Overload | M = 1.300 menit | S1=680, S2=570, overload=50 menit |
| 6 | Hanya S1 aktif | M = 500, S1 only | S1=500, overload=180 |
| 7 | Hanya S2 aktif | M = 500, S2 only | S2=500, overload=330 |
| 8 | Multiple parts | Part F: 500 min, Part G: 800 min | Backlog 50 min, 30 pcs |
| 9 | Kanban parsial | 1.005 pcs, k=10 | Parsial 5 pcs di S1 |
| 10 | Holiday | 12-18 Des (holiday) | Hari 18 tidak terproses |
| 11 | MASTER_DATA_MISSING | cycleTime null | Warna merah, tidak allocation |
| 12 | Load imbalance | M=600, M=200 | Warning, coba rebalance |

### Integration Tests

| # | Kasus | Description |
|---|-------|-------------|
| 1 | Idempotent calculate | Dua call hasil sama |
| 2 | Permission | Hanya admin yang bisa calculate |
| 3 | Status flow | Draft → Calculated → Approved |
| 4 | No production DB changes | Hanya SELECT, tidak INSERT/UPDATE |

---

## 9. Risiko Performa

### Constraint yang Diperhatikan

1. **Subset-sum DP:** untuk pilihan kombinasi kanban per shift
   - Batas input: maksimal 100 kanban per hari
   - Memori: O(M) di mana M = total menit
   
2. **Load leveling:** lokal search
   - Iterasi maksimal 100 kali
   - Hanya pindahkan kanban utuh

3. **Batch processing:** proses per tanggal
   - Tidak memuat seluruh minggu sekaligus

---

## 10. Checklist Implementasi

- [ ] Perbaiki `maxOvertimeMinutes` S1 dari 9 ke 200
- [ ] Tambahkan fields missing ke WeeklyProductionPlanDay di schema
- [ ] Buat service `productionPlanning.service.ts`
- [ ] Tambah endpoint `POST /:id/calculate`
- [ ] Implementasi shift balancing formulas
- [ ] Implementasi overload detection
- [ ] Implementasi backlog calculation
- [ ] Implementasi tie-break deterministic
- [ ] Buat golden tests 28 kasus
- [ ] Update dokumentasi PROGRESS.md, NEXT-STEP.md

---

## 11. Kesimpulan

### Keputusan yang Diperlukan dari Pengguna

1. **A-02:** Bagaimana definisikan buffer 4 jam?
2. **A-06:** Apakah production date 1 hari sebelum collect?
3. **A-08:** Apakah cycleTime sudah termasuk efisiensi 85%?

### Langkah Selanjutnya

Setelah desain disetujui, implementasikan:

1. Stage 4.1 — Perbaiki schema (add missing fields)
2. Stage 4.2 — Production Planning Service
3. Stage 4.3 — API Routes
4. Stage 4.4 — Testing (unit + integration)

---

## 12. Lampiran

### Ringkasan Perbedaan Schema Stage 3 vs Stage 1

| Entity | Fields di Schema Stage 3 | Fields yang Dibutuhkan Stage 1 |
|--------|---------------------------|----------------------------------|
| WeeklyProductionPlan | 20 fields | ~30 fields (missing: production dates, approval, release) |
| WeeklyProductionPlanLine | ~20 fields | ~25 fields (missing: stock fields, production totals) |
| WeeklyProductionPlanDay | ~10 fields | ~20 fields (missing: all production allocation fields) |

### Ringkasan Container

**Container yang sudah benar:**
- Production API routing, authentication, validation
- Calendar defaults, distribution algorithm
- Master data status detection

**Container yang perlu dibangun:**
- Production planning service (core algorithm) ✅ selesai (`backend/src/services/productionPlanning.service.ts` + `backend/src/lib/kanbanAllocation.ts`)
- Production allocation field updates (persist — schema Stage 4 belum di-migrate)
- Capacity snapshot fields on plan
- Approval/release workflow fields

---

## 13. Verifikasi Algoritma Independen — 2026-12-12

Validasi dilakukan dengan skrip `backend/verify-stage4.ts` (read-only, tanpa DB,
tanpa persistence). Expected value dihitung manual dari Stage 1 Revisi 3 §11-§13,
bukan disalin dari output implementasi. Hasil: **57/57 cek lulus**,
237/237 unit test lulus, typecheck lulus, build lulus.

### 13.1 M = 1.000 (overtime) — bukti tie-break 550/450

Target ideal §11.2: R=100, OT1=75, OT2=25 → S1=555, S2=445. Tidak terjangkau
dengan kanban 10 menit. Dua kandidat reachable:

| Metrik (§13) | Kandidat A: S1=550 / S2=450 | Kandidat B: S1=560 / S2=440 |
|---|---|---|
| Normal used | 480 / 420 | 480 / 420 |
| Overtime used | 70 / 30 | 80 / 20 |
| Normal spare | 0 / 0 | 0 / 0 |
| Overtime spare | 130 / 120 | 120 / 130 |
| Total spare | 130 / 120 | 120 / 130 |
| **§12.6-1** biaya fase `|OTspare_S1 − OTspare_S2|` | 10 | 10 → **tie** |
| **§12.6-2** total overtime | 100 | 100 → **tie** |
| **§12.6-3** spare shift penerima unit (S1) | total 130, OT 130 | total 120, OT 120 |

Total overtime kedua kandidat **sama** (100), jadi pemenang ditentukan
§12.6-3: split yang menyisakan spare lebih besar pada shift penerima unit
tambahan (S1) menang. S1 spare A = 130 > B = 120 → **A (550/450) menang**.
Implementasi memakai metrik `s1Spare = (680−s1) + max(0, 200−OT1)` = 260 vs 240,
konsisten dengan §12.6-3. Verifikasi: `cost` 10 vs 10, `overtimeUsed` 100 vs 100,
`s1Spare` 260 vs 240.

### 13.2 Overload M = 1.300 — urutan backlog dulu

1. `excess = 1300 − 1250 = 50` menit.
2. `selectBacklogDP` dijalankan **sebelum** alokasi shift.
3. Kanban 10 menit/10 pcs seragam → subset durasi ≥ 50 dengan pcs minimum =
   5 kanban = 50 menit / 50 pcs (satu-satunya pilihan pada part seragam).
4. Workload tersisa = 1.250 menit / 125 kanban.
5. Split ke kapasitas maksimum: S1=680 (68 kanban), S2=570 (57 kanban).

Backlog per part:

| Part | Kanban | Pcs | Menit |
|---|---:|---:|---:|
| PART-A | 5 | 50 | 50 |

Konservasi terbukti: 68+57+5 = 130 kanban, 680+570+50 = 1.300 menit,
1.300 pcs. **Tidak ada overload 0 siluman.**

Contoh golden spec §12.4 (F 10 menit/10 pcs ×5, G 40 menit/20 pcs ×2, excess 50):
DP memilih 1×F + 1×G = 50 menit / **30 pcs** — bukan 5×F (50 pcs) atau
2×G (80 menit/40 pcs). Cocok dengan spec.

### 13.3 Single shift

| Kasus | Kapasitas | Hasil verifikasi |
|---|---|---|
| S1-only, M=500 | max 680 | Teralokasi penuh 500, normal 480 / OT 20, OTspare 180, totSpare 180, **tanpa OVERLOAD**, backlog 0. Kelebihan 20 menit di atas normal diserap kapasitas OT — bukan backlog tersembunyi. |
| S1-only, M=700 | max 680 | Overload pre-rounding 20 menit. Kanban utuh 10 menit → backlog **tepat 2 kanban / 20 pcs / 20 menit**, teralokasi 680. Backlog aktual = pre-rounding, tidak disembunyikan pembulatan. |
| S2-only, M=500 | max 570 | Teralokasi penuh 500, normal 420 / OT 80, OTspare 70, totSpare 70, tanpa OVERLOAD. |
| S2-only, M=700 | max 570 | Overload pre-rounding 130 menit → backlog **13 kanban / 130 pcs / 130 menit**, teralokasi 570. |

**Bug ditemukan dan diperbaiki** di `productionPlanning.service.ts`:
excess backlog dan `overloadMinutes` sebelumnya memakai `totalMinutes − 1250`
untuk SEMUA kasus, sehingga single-shift overload (mis. S1-only 700) menghitung
excess = max(0, 700−1250) = 0 → backlog 0 padahal demand melebihi cap 680.
Sekarang cap dipakai shift-spesifik (680 S1-only, 570 S2-only, 1250 dual-shift),
dan `allocationStatus` OVERLOAD juga dipicu warning OVERLOAD single-shift.

### 13.4 Load leveling

| Skenario | Awal | Akhir | Kanban pindah | Warning |
|---|---|---|---|---|
| A: deadline & kalender izinkan (deadline 12-15) | 600 / 100 | **350 / 350** | 25 | tidak ada |
| B: deadline memblokir (day1 deadline 12-14 < 12-15) | 600 / 100 | 600 / 100 | 0 | LOAD_IMBALANCE |
| C: target hari Minggu (2026-12-13, non-workday) | 600 / 100 | 600 / 100 | 0 | LOAD_IMBALANCE |
| D: target hari libur (2026-12-18 di holiday list) | 600 / 100 | 600 / 100 | 0 | LOAD_IMBALANCE |

Total beban selalu dipertahankan (700).

### 13.5 Determinisme dan konservasi

- Dua run input identik (allocate + backlog + leveling, multi-part) → JSON output identik.
- Semua skenario: pcs masuk = pcs teralokasi + backlog. Tidak ada demand hilang.
- Kanban parsial tidak dipecah antar shift (test terpisah mengunci ini).

### 13.6 Temuan verifikasi terhadap test lama

Empat test baru awalnya gagal karena kesalahan test, bukan algoritma:

1. Overtime M=1000 menargetkan 555 — tak terjangkau granularity 10 menit; diubah ke 550/450.
2. Overload M=1300 memanggil `allocateDayToShifts` langsung tanpa backlog DP; diubah mengikuti pipeline §12.4.
3. S1-only M=500 menuntut warning OVERLOAD padahal 500 ≤ 680; diganti kasus M=700.
4. Load leveling menaruh 10 menit (bukan 100) di hari kedua dan deadline memblokir; dipisah jadi dua skenario (berhasil / ditolak).