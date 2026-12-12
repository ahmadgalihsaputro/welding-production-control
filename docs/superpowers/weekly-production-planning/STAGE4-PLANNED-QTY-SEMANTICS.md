# Stage 4 — Semantik `plannedQtyPcs` (Audit, 2026-12-12)

Status: **IMPLEMENTED (PQ-01 Opsi C, disetujui 2026-12-12)**. Lihat
[STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md](./STAGE4-PLANNED-QTY-IMPLEMENTATION-PLAN.md)
untuk rencana yang dijalankan.

---

## 1. Arti field berdasarkan bukti

### 1.1 Dua field yang berbeda (jangan dicampur)

| Field | Model | Isi aktual di code | Bukti |
|---|---|---|---|
| `WeeklyProductionPlanLine.customerCollectQty` | per line per plan | **Total demand selama periode mingguan** | Dibuat sekali per line dari input form (`routes/weeklyPlan.ts:176,277`); dipakai sebagai `total` untuk distribusi harian (`weeklyPlan.ts:166` → `distributeDays(line.customerCollectQty, dates, …)`); frontend list menjumlahkannya sebagai "Total … pcs" per plan (`WeeklyPlanListPage.tsx:137`) |
| `WeeklyProductionPlanDay.customerCollectQty` | per line per tanggal | **Demand harian** hasil `splitEvenly` | `lib/weeklyPlan.ts:62-68,78-96`: "The remainder goes to the earliest dates … so the sum always equals the total"; komentar `distributeDays`: "this is customer demand, not production shift allocation" |

### 1.2 `plannedQtyPcs` menurut dokumen

- `STAGE-1-BUSINESS-RULES.md` §15.2 (line 874-896): `plannedQtyPcs` berada di
  `WeeklyProductionPlanDay`, bersebelahan dengan `plannedKanban`, `partialPcs`,
  `overloadMinutes`, `backlogPcs`, dengan unique key
  `@@unique([lineId, productionDate, targetShift])` — grup field alokasi
  **per tanggal produksi**.
- `STAGE-4-PRODUCTION-PLANNING-ENGINE.md` §4.1 (line 151): `plannedQtyPcs`
  = "Jumlah pcs yang direncanakan", didefinisikan pada tabel "Daily
  Production Allocation" — skala harian.
- Schema aktual (`schema.prisma:325`): `plannedQtyPcs Int?` berdiri di samping
  `customerCollectQty` (harian, line 318), `plannedKanban` (harian), dan
  `backlogPcs` — satu row = satu (line, tanggal).
- `STAGE-1-BUSINESS-RULES.md` line 707: invarian rilis — "total pcs terpenuhi +
  backlog = demand customer"; line 1136-1137: "Release hanya untuk [teralokasi];
  backlog tetap tercatat".

**Kesimpulan dokumen**: `plannedQtyPcs` adalah kuantitas produksi terencana
**untuk satu tanggal**, bukan total mingguan. Namun tidak ada satu kalimat pun
yang mendefinisikan secara eksplisit apakah isinya "demand harian", "pcs
teralokasi", atau "teralokasi + backlog". Definisi final = **keputusan user**
(lihat §5).

### 1.3 Arti field dalam code saat ini

`productionPlanningCore.ts:477` (di breakdown `lines` per `DailyAllocation`):

```ts
plannedQtyPcs: line.customerCollectQty,
```

`line` di sini `PlanningLineInput` yang datanya dari
`WeeklyProductionPlanLine.customerCollectQty` (`productionPlanning.service.ts:113`)
= **total mingguan**. Jadi code memakai interpretasi total mingguan, dan nilai
itu ditulis ulang di setiap row hari.

---

## 2. Alur nilai: dari weekly demand sampai day allocation

1. Admin isi form: per part, `customerCollectQty` = total mingguan
   (`WeeklyPlanFormPage.tsx:471` → POST `weeklyPlanCreateSchema`).
2. `routes/weeklyPlan.ts:166`: `distributeDays(line.customerCollectQty, dates, qtyPerKanban)`
   → per tanggal: `customerCollectQty` harian, `plannedKanban`, `partialPcs`,
   `cumulativeQty`. Disimpan ke `WeeklyProductionPlanDay`.
3. Stage 4 `calculatePlanProduction` (`productionPlanning.service.ts:110-122`):
   memetakan line → `PlanningLineInput` (memuat **dua** qty: line-level total
   dan day-level harian). Core hanya memakai qty harian untuk membangun unit
   kanban (`productionPlanningCore.ts:326`); qty line-level hanya dipakai untuk
   `plannedQtyPcs` di breakdown `lines`.
4. Core: unit per tanggal → load leveling → DP shift → (overload) DP backlog →
   breakdown `lines` per hari, termasuk `plannedQtyPcs` (**total mingguan**),
   `s1Pcs`, `s2Pcs`, `backlogPcs`.
5. Persist (`persistProductionAllocation` → `buildDayAllocationUpdate`,
   `productionPlanning.service.ts:149`): menulis `plannedQtyPcs` dari breakdown
   ke **setiap** `WeeklyProductionPlanDay` row.
6. API `POST /:id/calculate` (`routes/weeklyPlan.ts:461`): mengembalikan
   `plannedQtyPcs` apa adanya.
7. Frontend: belum ada UI Stage 4; hanya tipe (`types/index.ts:538`).
   Demo server tidak menampilkan `plannedQtyPcs`.

---

## 3. Temuan ketidaksesuaian

| # | Temuan | Bukti | Dampak |
|---|---|---|---|
| F-1 | `plannedQtyPcs` per row hari = total mingguan → total mingguan terulang di setiap hari | `productionPlanningCore.ts:477` + persist `service.ts:149` | Σ `plannedQtyPcs` antar hari = demand × jumlah hari (dihitung 6× pada periode 6 hari) |
| F-2 | Test DB mengunci semantik yang salah | `tests/db/stage4Persist.test.ts:216-221` (`plannedQtyPcs + backlogPcs === line.customerCollectQty` per hari) dan line 239 (`totalPcs === COLLECT_QTY * 2` untuk 2 hari) | Invarian "no pcs lost" terpenuhi hanya karena demand dihitung dua kali secara sengaja; test perlu dibalik saat fix |
| F-3 | Row hari sudah punya anchor demand harian sendiri (`customerCollectQty` di Day) tetapi tidak dipakai persist | `schema.prisma:318` | Fix tidak butuh migration |
| F-4 | Breakdown `lines` core muncul di **setiap** hari untuk semua line (nilai 0 di hari tanpa unit) | `productionPlanningCore.ts:457` (`Array.from(lineById.values())`) | Persist melewati semua kombinasi line×tanggal; bila satu line tidak punya day row pada tanggal tertentu → error "Day row not found" (`service.ts:212-215`). Pre-existing, terpisah dari definisi field |
| F-5 | Setelah load leveling, unit bisa pindah tanggal; alokasi hari itu tidak selalu sama dengan demand harian `customerCollectQty` | `kanbanAllocation.ts:702-714` (unit pindah antar tanggal) | `plannedQtyPcs` yang benar = pcs yang benar-benar dialokasikan hari itu (`s1Pcs + s2Pcs`), bukan salinan demand harian; `backlogPcs` melengkapi sisanya |
| F-6 | API mengembalikan dua qty bersebelahan tanpa penjelasan: `plan.lines[].customerCollectQty` (mingguan), `plan.lines[].days[].customerCollectQty` (harian), `dailyAllocations[].lines[].plannedQtyPcs` (saat ini = mingguan) | `routes/weeklyPlan.ts:375-388,458-468` | Konsumen API mudah salah baca |

---

## 4. Contoh angka (600 pcs, 6 hari kerja)

Distribusi `splitEvenly(600, 6)` = `[100, 100, 100, 100, 100, 100]`, Σ = 600.
Contoh tidak habis dibagi: `splitEvenly(602, 6)` = `[101, 101, 100, 100, 100, 100]`, Σ = 602 (sisa 2 ke dua tanggal terawal, tidak hilang).

Angka di bawah memakai 600, cycle 60 s, qtyPerKanban 10, hari normal tanpa
overload; satu hari overload diperlihatkan terpisah.

### Interpretasi A — total mingguan di setiap hari (code saat ini)

| Tanggal | demand harian | plannedQtyPcs | backlogPcs | Σ planned antar hari |
|---|---|---|---|---|
| 14 Dec | 100 | **600** | 0 | |
| 15 Dec | 100 | **600** | 0 | |
| … | 100 | **600** | 0 | |
| 19 Dec | 100 | **600** | 0 | |
| **Σ** | 600 | **3600** | 0 | 6× demand ✗ |

Invarian "jumlah plannedQtyPcs seluruh hari = total demand" **gagal** (3600 ≠ 600);
demand dihitung enam kali. Test DB saat ini menyembunyikan ini dengan membandingkan
per hari terhadap total mingguan, bukan antar hari.

### Interpretasi B — demand harian (salinan `splitEvenly`)

| Tanggal | plannedQtyPcs | Σ antar hari |
|---|---|---|
| 14 Dec | 100 | |
| … | 100 | |
| 19 Dec | 100 | |
| **Σ** | **600** ✓ | |

Konservasi lolos, tetapi `plannedQtyPcs` menjadi duplikat persis dari
`Day.customerCollectQty` yang sudah ada, dan tidak menggambarkan alokasi Stage 4
(hari overload: demand 100 tetap tertulis "planned 100" padahal hanya 80
teralokasi — backlog jadi tidak terwakili di planned).

### Interpretasi C — pcs teralokasi hari itu (s1Pcs + s2Pcs; backlogPcs melengkapi)

Hari normal (semua unit teralokasi):

| Tanggal | plannedQtyPcs | backlogPcs | planned+backlog | Σ antar hari |
|---|---|---|---|---|
| 14 Dec | 100 | 0 | 100 | |
| … | 100 | 0 | 100 | |
| 19 Dec | 100 | 0 | 100 | |
| **Σ** | 600 | 0 | 600 | = demand ✓ |

Hari overload (contoh: demand 100, hanya 80 teralokasi):

| plannedQtyPcs | backlogPcs | planned+backlog |
|---|---|---|
| 80 | 20 | 100 ✓ |

Konservasi: Σ(planned + backlog) antar hari = 600 = total mingguan; tidak ada
demand hilang atau dobel; `backlogPcs` terpakai sesuai Stage 1 §10.4; release
hanya menyentuh `plannedQtyPcs` (Stage 1: "Release hanya untuk teralokasi").

---

## 5. Rekomendasi (menunggu persetujuan user)

**Rekomendasi: Interpretasi C** — `WeeklyProductionPlanDay.plannedQtyPcs` = pcs
teralokasi line pada tanggal produksi itu (`s1Pcs + s2Pcs` dari breakdown core),
`backlogPcs` = pcs tidak teralokasi, sehingga `plannedQtyPcs + backlogPcs =
unit harian line pada tanggal itu` dan Σ antar hari = total mingguan.

Alasan:
1. Satu-satunya interpretasi yang konsisten dengan struktur schema Day
   (`plannedQtyPcs` bersebelahan `plannedKanban`/`partialPcs`/`backlogPcs`,
   unique per `lineId+productionDate`).
2. Konsisten dengan invarian Stage 1 line 707 ("terpenuhi + backlog = demand")
   dan aturan rilis ("Release hanya untuk teralokasi").
3. `backlogPcs` menjadi bermakna; Interpretasi B membuatnya redundan.
4. Tahan terhadap load leveling (F-5): yang direncanakan = yang benar-benar
   ditempatkan di tanggal itu.

**Poin yang butuh keputusan eksplisit user** (tidak bisa dipastikan dari sumber
tanpa tebak):
1. Definisi final `plannedQtyPcs`: teralokasi saja (C, rekomendasi), demand
   harian (B), atau pertahankan total mingguan (A).
2. Apakah baris `lines` pada hari tanpa unit untuk line tersebut boleh tidak
   ditulis/tidak dikembalikan (terkait F-4 dan error persist "Day row not
   found"), atau tetap ditulis dengan 0.

---

## 6. Dampak perubahan (jika Interpretasi C disetujui)

- **Core** (`productionPlanningCore.ts:477`): satu baris —
  `plannedQtyPcs: lineS1Pcs + lineS2Pcs` (di breakdown `lines`; variabel sudah
  ada di scope). Algoritma alokasi tidak berubah.
- **Persistensi** (`buildDayAllocationUpdate`): tidak ada perubahan code;
  nilai yang ditulis berubah otomatis karena passthrough (`service.ts:149`).
  Tanpa migration (field `Int?` sudah ada).
- **API** `weeklyPlan.ts`: tidak ada perubahan code; konsumen melihat semantik
  baru. Disarankan menambah komentar/keterangan field di response.
- **Frontend**: tidak ada UI Stage 4; hanya `types/index.ts` — tidak ada
  perubahan wajib. Halaman list/form memakai `customerCollectQty` dan tidak
  terpengaruh.
- **Demo server**: tidak memakai `plannedQtyPcs`; opsional menampilkan kolom.
- **Test yang harus diubah**: `tests/db/stage4Persist.test.ts:216-221,239`
  (invarian per hari terhadap demand harian + Σ antar hari = total mingguan).
- **Test yang harus ditambah** (bagian 7).

---

## 7. Test yang perlu ditambahkan (setelah definisi disetujui)

1. **Core**: Σ `plannedQtyPcs` antar hari + Σ `backlogPcs` antar hari = total
   demand mingguan, untuk demand habis dibagi (600/6) dan tidak habis dibagi
   (602/6 → `[101,101,100,100,100,100]`).
2. **Core**: per hari, `plannedQtyPcs + backlogPcs = s1Pcs + s2Pcs + backlogPcs`
   = total pcs unit line pada tanggal itu (post load-leveling).
3. **Core**: hari overload — `plannedQtyPcs < demand harian`, `backlogPcs > 0`,
   `planned + backlog = demand harian`.
4. **Core**: hari tanpa unit untuk suatu line → `plannedQtyPcs = 0` (atau baris
   tidak ada, sesuai keputusan F-4).
5. **Persist (unit)**: `buildDayAllocationUpdate` menulis `plannedQtyPcs` dari
   breakdown, bukan dari total line.
6. **Persist (DB)**: setelah persist, Σ `plannedQtyPcs + backlogPcs` antar hari
   = `WeeklyProductionPlanLine.customerCollectQty`; tiap hari
   `plannedQtyPcs + backlogPcs = Day.customerCollectQty` (dengan catatan
   leveling).
7. **API**: response `/calculate` konsisten dengan semantik baru.

---

## 8. Status

- Audit selesai. **PQ-01 disetujui (Opsi C) 2026-12-12 dan sudah diimplementasi**:
  `plannedQtyPcs = lineS1Pcs + lineS2Pcs` (`productionPlanningCore.ts:477`).
- PQ-02 disetujui (Opsi A): baris line tanpa unit tetap disimpan dengan nilai 0.
- Verifikasi: 280 unit test lulus (termasuk 5 test regresi PQ-01/PQ-02),
  5 test persist DB lulus di `wpc_test_20261212`, typecheck + build lulus,
  smoke demo server konsisten (`plannedQtyPcs = s1Pcs + s2Pcs`).
