# Stage 1 — Business Rules dan Desain Algoritma (Revisi 3)

Tanggal: 2026-12-10
Status: **Ready for Approval. Belum Approved.**
Menggantikan Revisi 1 dan Revisi 2.
Sifat: dokumentasi dan desain. Tidak ada perubahan source code, schema, migration, atau data.

Keputusan resmi: Q-01 sampai Q-07 berstatus **Accepted** di `DECISIONS.md`.
Asumsi A-01 sampai A-12 belum semuanya diterima; status jujur ada di bagian 22.
Temuan review final ada di bagian 24.6 sampai 24.8.

---

## 1. Tujuan dan ruang lingkup

Weekly Production Planning Assy mengubah customer collect mingguan menjadi rencana
produksi per tanggal dan shift, lalu menjadi antrean setelah disetujui.

Termasuk:

- Part Assy line Robot G.
- Perhitungan kebutuhan dari customer collect dan stok.
- Kapasitas Shift 1 dan Shift 2 dalam menit.
- Pembagian beban per hari dan per shift dengan sisa waktu seimbang.
- Kanban utuh, kanban parsial, dan sisa pcs.
- Status, revisi, approval, release, audit.
- Rencana transisi Stage 6–7 tanpa antrean ganda.

Tidak termasuk:

- Sub Assy, Press Part, Child Part, Bolt, Nut.
- Perubahan alur supplier.
- Perubahan collect scan sebelum Stage 7.
- Perubahan aturan shift scan yang sudah berjalan.

---

## 2. Prinsip yang mengikat

1. Perhitungan hanya di backend.
2. Cycle time resmi: `ProductionPart.cycleTime`, detik per pcs.
3. Kapasitas resmi: menit bulat; S1 680, S2 570.
4. Tujuan pembagian shift: **sisa waktu produktif seimbang**, bukan proporsi kapasitas.
5. Kanban adalah unit fisik; kanban utuh tidak dipecah antarshift.
6. Pcs dan kanban tidak boleh hilang karena pembulatan.
7. Plan approved/released tidak ditimpa; perubahan membuat revisi.
8. Release idempotent dan tidak boleh membuat antrean ganda.
9. Stok tidak berubah saat approve atau release.
10. Asumsi tanggal dan buffer tidak boleh disembunyikan.

---

## 3. Sumber data dan kepemilikan

| Data | Sumber resmi | Dipakai untuk | Snapshot |
|---|---|---|---|
| Cycle time | `ProductionPart.cycleTime` (detik/pcs) | konversi pcs ke menit | ya |
| Qty per kanban | `KanbanPartConfig.quantity` → `ProductionPart.packaging` → `StockItem.packaging` | kanban dan label | ya |
| Stok | `StockItem.store`, `buffer`, `safetyStock` | kebutuhan neto | ya |
| Kapasitas shift | `ShiftConfig` | batas alokasi | ya |
| Hari kerja | `AppSetting` `production-calendar` | tanggal produksi valid | ya |
| Customer collect | input Admin | demand dan deadline | ya |
| Model / line | `ProductionPart` | area dan queue | ya |

Urutan qty per kanban mengikuti kode aktual `resolveQtyPerKanban`:

```text
KanbanPartConfig.quantity > ProductionPart.packaging > StockItem.packaging
```

`production-capacity.pcsPerHour` tidak dipakai untuk planning.
`Routing.cycleTime` tidak dijumlahkan dengan `ProductionPart.cycleTime`.

---

## 4. Validasi Master Data

| Kondisi | Status | Dampak |
|---|---|---|
| `cycleTime` null, 0, negatif, bukan angka | `MASTER_DATA_MISSING` | tidak boleh release |
| Qty per kanban tidak ditemukan | `MASTER_DATA_MISSING` | tidak boleh release |
| `StockItem` tidak ada | `MASTER_DATA_MISSING` | tidak boleh release |
| Store location tidak ada / tidak aktif | `LOCATION_MISSING` | release diblokir |
| Part bukan Assy | `OUT_OF_SCOPE` | tidak dihitung |
| Demand neto 0 | `NO_PRODUCTION_REQUIRED` | line tetap tersimpan |

Aturan:

- Part `MASTER_DATA_MISSING` tetap tampil dengan alasan.
- Plan boleh `Calculated` dengan warning.
- Approve ditolak selama ada line `MASTER_DATA_MISSING`.
- Release ditolak untuk line tidak valid.
- Tidak ada default cycle time.

---

## 5. Model kapasitas

Kapasitas produktif bersih, sudah memperhitungkan istirahat:

| Parameter | Shift 1 | Shift 2 |
|---|---:|---:|
| Normal | 480 menit | 420 menit |
| Overtime maksimum | 200 menit | 150 menit |
| Maksimum | 680 menit | 570 menit |
| Maksimum jam desimal | 11,33 jam | 9,5 jam |

Aturan:

- Normal dan overtime disimpan sebagai bilangan bulat menit.
- Tidak ada pengurangan istirahat lagi.
- Overtime hanya dipakai bila beban normal tidak cukup.
- S1 tidak boleh melebihi 680; S2 tidak boleh melebihi 570.
- Plan menyimpan snapshot kapasitas.

Total normal harian: `480 + 420 = 900`.
Total maksimum harian: `680 + 570 = 1.250`.

---

## 6. Demand dan stok

### 6.1 Arti field stok yang diperiksa

| Field | Arti dari source code | Dipakai untuk planning? |
|---|---|---|
| `StockItem.store` | saldo pcs di store, berubah lewat ledger | ya, kandidat stok tersedia |
| `StockItem.buffer` | angka pcs pada StockItem; baseline Assy semua 0; tidak ditemukan logika yang mengisinya | belum jelas |
| `StockItem.safetyStock` | batas minimum status `low`/`safe`; seed menghitung `max(packaging, ceil(maxStore × 0.15))` | belum jelas apakah sudah termasuk buffer 4 jam |
| `BufferItem` | box pending menunggu Store In, punya `waitingMinutes`; bukan reservasi stok | tidak otomatis |
| `InventoryLocation.capacity` | kapasitas fisik lokasi (pcs) | tidak dipakai untuk buffer waktu |

Tidak ditemukan implementasi "buffer 4 jam" di Master Data atau source code.
`buffer` di StockItem bukan durasi dan `waitingMinutes` di BufferItem bukan
kebutuhan produksi 4 jam.

Bukti tambahan:

- `safetyStock` = 15% dari `maxStore`, bukan durasi. Nilai itu **tidak otomatis**
  sama dengan buffer 4 jam.
- `StockItem.buffer` selalu `0` pada seed Assy. Tidak ada kode yang mengisinya.
- `InventoryLocation` hanya punya `capacity Int`. Tidak ada field jam buffer.
- Tidak ada konstanta atau setting 4 jam di backend maupun frontend.

### 6.2 Status rumus stok

Rumus `availableStockPcs = store − safetyStock` **belum final**.
A-02 berstatus **menunggu keputusan pengguna** dan tetap blocker Stage 2,
sampai pengguna menjelaskan:

1. Buffer 4 jam didefinisikan dalam pcs atau menit?
2. Field mana yang menyimpannya: `StockItem.buffer`, `safetyStock`, atau lainnya?
3. Apakah `safetyStock` sudah mencakup buffer 4 jam?
4. Buffer dihitung dari laju produksi part atau dari lokasi?

Kandidat rumus, belum dipilih:

```text
A. available = store − safetyStock
B. available = store − safetyStock − buffer4hPcs
C. available = store − buffer4hPcs
```

Jika `safetyStock` sudah mencakup buffer 4 jam, memakai B berarti mengurangi dua kali.
Jangan memilih sebelum bukti.

Stage 2 tidak boleh mengubah stok atau menetapkan rumus sebelum A-02 dijawab.

---

## 7. Konversi waktu

```text
productionSeconds = quantityPcs × cycleTimeSeconds
productionMinutes = productionSeconds / 60
```

- Perhitungan internal memakai detik.
- Pembandingan kapasitas memakai menit.
- Pembulatan ke atas hanya saat memeriksa batas.
- Efisiensi 85% belum dipakai; lihat A-08.

---

## 8. Kanban dan sisa

```text
k              = qty per kanban
fullKanban     = floor(totalPcs / k)
remainderPcs   = totalPcs % k
kanbanRequired = fullKanban + (remainderPcs > 0 ? 1 : 0)
```

Aturan:

- Unit alokasi adalah kanban utuh.
- `remainderPcs` menjadi satu kanban parsial.
- Kanban utuh tidak dipecah antarshift.
- Kanban parsial berada pada satu shift dan satu tanggal.
- Jumlah pcs seluruh unit harus sama dengan `netRequirementPcs`.
- Jumlah label line harus sama dengan `kanbanRequired`.
- Jika satu kanban melebihi kapasitas satu shift, beri warning
  `KANBAN_EXCEEDS_SHIFT_CAPACITY`; kanban tetap utuh.

---

## 9. Hari kerja dan pemetaan tanggal produksi

### 9.1 Hari kerja

- Default 5 hari.
- Admin dapat memilih 5, 6, atau tanggal spesifik.
- Tanggal harus lolos production calendar.
- Hari libur tidak boleh dipakai.
- Sabtu hanya dipakai bila dipilih dan calendar menyatakan Sabtu kerja.
- Jumlah hari tidak boleh 0.

### 9.2 Referensi tanggal

Contoh yang harus dipertahankan:

```text
Customer collect : 14–18 Desember 2026
Production period: 11–17 Desember 2026
```

Referensi ini menunjukkan produksi dimulai sebelum collect pertama dan berakhir
sebelum collect terakhir. Namun dokumen ini **tidak menetapkan** bahwa lead time
otomatis 3 hari kalender atau 3 hari kerja.

### 9.3 Status aturan tanggal

A-06 berstatus **blocker, menunggu keputusan pengguna**. Yang belum diketahui:

1. Offset dari tanggal collect ke tanggal produksi: 0, 1, 2, 3 hari, atau lain?
2. Offset dihitung dalam hari kalender atau hari kerja?
3. Apakah produksi pada tanggal collect yang sama diizinkan?
4. Bagaimana hari libur menggeser deadline?
5. Apakah setiap part punya deadline berbeda atau satu deadline per periode?
6. Bagaimana `CollectPlan.deliveryDate` berhubungan dengan `collectDate`?
   Field `deliveryDate` ada di schema dan API, tetapi tidak ditemukan logika
   yang memakainya.

Aturan yang berlaku sampai A-06 dijawab:

- Setiap unit memiliki `deadline` eksplisit dari input Admin.
- Produksi hanya boleh pada tanggal kerja `<= deadline`.
- Jika offset dipakai, offset disimpan di plan, bukan hard-code.
- Jika tidak ada tanggal feasible, unit menjadi backlog `DEADLINE_MISSED`.
- Sistem tidak boleh mengarang offset tiga hari.

### 9.3a Usulan aturan sementara (Proposed, belum Accepted)

Usulan yang **belum disetujui** pengguna:

> Setiap kebutuhan customer collect diproduksi pada satu hari kerja sebelumnya
> menurut `ProductionCalendar`.

Definisi "satu hari kerja sebelumnya":

1. Ambil tanggal collect.
2. Mundur satu hari kalender.
3. Selama tanggal itu bukan hari kerja menurut `ProductionCalendar`
   (weekend atau holiday), mundur lagi satu hari.
4. Tanggal pertama yang merupakan hari kerja adalah production date.

Aturan ini tidak memakai offset 3 hari dan tidak menggunakan hari kalender
sebagai lead time.

Contoh untuk referensi 14–18 Desember 2026:

| Customer collect | Hari | Production date | Hari |
|---|---|---|---|
| 14 Desember 2026 | Senin | 11 Desember 2026 | Jumat |
| 15 Desember 2026 | Selasa | 14 Desember 2026 | Senin |
| 16 Desember 2026 | Rabu | 15 Desember 2026 | Selasa |
| 17 Desember 2026 | Kamis | 16 Desember 2026 | Rabu |
| 18 Desember 2026 | Jumat | 17 Desember 2026 | Kamis |

Tabel ini menghasilkan production period 11–17 Desember 2026, sama dengan
referensi di bagian 9.2. Itu bukti usulan konsisten dengan contoh, bukan bukti
persetujuan.

Status: **Proposed**. Jangan mengaktifkan aturan ini sebelum pengguna menerima.
Sampai itu, `deadline` tetap berasal dari input Admin.

### 9.4 Contoh pengaruh kalender

Jika offset 3 hari kalender dan collect Senin 14 Desember, deadline = Jumat 11
Desember. Jika 11 Desember libur, deadline bergeser ke hari kerja sebelumnya
menurut kalender. Jika offset 3 hari kerja, hasilnya berbeda dan bisa berada di
minggu sebelumnya. Kedua aturan tidak boleh dicampur tanpa keputusan.

---

## 10. Load leveling harian dan agregasi multi-part

Distribusi demand tidak boleh hanya membagi jumlah kanban rata, karena setiap
part punya cycle time dan qty per kanban berbeda.

### 10.1 Prinsip

- **`M` selalu berarti menit beban pada SATU tanggal produksi**, bukan menit
  seluruh minggu.
- `M(date) = Σ productionMinutes(part, date)` untuk semua Part Number yang
  dijadwalkan pada tanggal itu.
- Beban harian diukur dalam menit, bukan jumlah kanban.
- Semua part pada tanggal yang sama dijumlahkan.
- Target beban harian = total menit / jumlah tanggal feasible, dibatasi kapasitas.
- Jika target harian melebihi kapasitas, overload dicatat sejak awal, bukan
  ditumpuk di satu hari.

### 10.1a Urutan perhitungan: mingguan ke harian

Urutan wajib, tidak boleh dibalik:

```text
1. Hitung demand mingguan per part       : netRequirementPcs(part)
2. Konversi ke unit kanban utuh + parsial per part
3. Bagi unit per part ke tanggal feasible (deadline + calendar)
4. Hitung M(date) = jumlah menit seluruh part pada tanggal itu
5. Tentukan shift aktif pada tanggal itu
6. Kapasitas tanggal = kapasitas shift aktif; hari non-working = 0
7. Alokasikan unit ke shift; hitung overload/backlog per tanggal
8. Jumlahkan hasil harian menjadi laporan mingguan
```

Aturan:

- Kapasitas **tidak** dihitung sekali untuk seminggu.
- Hari non-working tidak mendapat kapasitas normal maupun overtime.
- Overload dihitung **per tanggal**, bukan dari total mingguan.
- Backlog per tanggal disimpan dan tetap tertaut ke demand customer asalnya.
- Laporan mingguan adalah penjumlahan hasil harian, bukan sumber perhitungan.
- Jangan membandingkan menit mingguan dengan kapasitas harian.

### 10.2 Algoritma load leveling

1. Buat daftar unit kanban seluruh part, termasuk kanban parsial.
2. Setiap unit memiliki durasi, pcs, part, dan deadline.
3. Urutkan unit: deadline paling awal, durasi terbesar, `partNumber` ascending.
4. Tempatkan setiap unit pada tanggal feasible dengan beban menit paling rendah.
   Feasible berarti: hari kerja, `<= deadline`, dan tidak melewati kapasitas maksimum.
5. Tie-break: tanggal paling awal, lalu shift S1.
6. Setelah semua unit ditempatkan, lakukan local search:
   - pindahkan satu unit dari hari paling berat ke hari paling ringan bila
     mengurangi selisih beban dan tidak melewati deadline/kapasitas;
   - tukar dua unit antarhari bila mengurangi selisih beban;
   - ulangi sampai tidak ada perbaikan.
7. Jika tidak ada tanggal feasible, catat unit sebagai backlog eksplisit.

Local search hanya memindahkan kanban utuh. Tidak ada pemindahan pcs sebagian,
kecuali kanban parsial yang memang satu unit tersendiri.

### 10.3 Kapan load leveling dilakukan

Load leveling dilakukan meskipun belum overload, bila:

- selisih beban harian tertinggi dan terendah lebih dari 1 unit kanban terbesar, atau
- satu hari memakai overtime sementara hari lain masih punya kapasitas normal.

Kondisi ini menghasilkan warning `LOAD_IMBALANCE`, bukan overload.
Tujuannya menghindari satu hari lembur ekstrem dan hari lain kosong.

### 10.4 Backlog

Backlog dicatat per part, tanggal, dan jumlah kanban/pcs.
Backlog tidak boleh hilang dan tidak boleh dihitung sebagai teralokasi.
Penyebab backlog:

- `OVERLOAD`
- `DEADLINE_MISSED`
- `NO_FEASIBLE_DATE`
- `KANBAN_EXCEEDS_SHIFT_CAPACITY`

---

## 11. Aturan pembagian shift: keseimbangan sisa waktu

Ini koreksi utama dari versi sebelumnya. Pembagian **bukan** proporsi 480:420.

Berlaku untuk satu tanggal produksi. `M` di bagian ini adalah beban menit
seluruh part **pada tanggal itu** (lihat bagian 10.1a). Bukan menit mingguan.

### 11.1 Fase normal `M <= 900`

Untuk `M >= 60`:

```text
targetS1 = (M + 60) / 2
targetS2 = (M - 60) / 2
```

Untuk `M < 60`:

```text
targetS1 = M
targetS2 = 0
```

Alasan: kapasitas normal S1 lebih besar 60 menit. Menambahkan 60 ke S1 membuat
sisa normal kedua shift sama:

```text
480 - targetS1 = 420 - targetS2 = (900 - M) / 2
```

Contoh wajib:

| M | Target S1 | Target S2 | Sisa normal S1 | Sisa normal S2 |
|---:|---:|---:|---:|---:|
| 200 | 130 | 70 | 350 | 350 |
| 600 | 330 | 270 | 150 | 150 |
| 780 | 420 | 360 | 60 | 60 |
| 900 | 480 | 420 | 0 | 0 |

Untuk `M < 60`, S2 tidak mungkin mendapat beban negatif. S1 memakai beban lebih
dulu; sisa normal tidak sama, dan itu keterbatasan yang sah.

### 11.2 Fase overtime `900 < M <= 1.250`

Normal dianggap penuh, lalu overtime dipakai:

```text
R = M - 900
```

Untuk `R <= 50`:

```text
OT1 = R
OT2 = 0
```

Untuk `R > 50`:

```text
OT1 = (R + 50) / 2
OT2 = (R - 50) / 2
```

Batas:

```text
0 <= OT1 <= 200
0 <= OT2 <= 150
```

Total beban:

```text
S1 = 480 + OT1
S2 = 420 + OT2
```

Contoh `M = 1.000`:

```text
R   = 100
OT1 = (100 + 50) / 2 = 75
OT2 = (100 - 50) / 2 = 25
S1  = 480 + 75 = 555
S2  = 420 + 25 = 445
```

Sisa overtime:

```text
200 - 75 = 125
150 - 25 = 125
```

### 11.3 Overload `M > 1.250`

```text
S1 = 680
S2 = 570
overloadMinutes = M - 1.250
```

Alokasi maksimal tetap dicatat; seluruh kekurangan menjadi backlog.

### 11.4 Hanya satu shift aktif

Jika Admin hanya mengaktifkan S1:

```text
S1 = min(M, 680)
overload = max(0, M - 680)
```

Jika hanya S2:

```text
S2 = min(M, 570)
overload = max(0, M - 570)
```

---

## 12. Algoritma diskrit untuk Kanban utuh

Rumus di bagian 11 menghasilkan target waktu kontinu. Implementasi harus memilih
kombinasi kanban utuh dari semua part untuk mendekati target.

### 12.1 Urutan prioritas

1. Penuhi seluruh demand sejauh kapasitas memungkinkan.
2. Jangan melewati kapasitas maksimum shift.
3. Hindari overtime selama alokasi normal masih feasible.
4. Seimbangkan sisa waktu sesuai fase normal atau overtime.
5. Minimalkan pcs yang tidak teralokasi.
6. Tie-break deterministik.

### 12.2 Representasi unit

```text
unit = {
  partNumber,
  sequence,        // urutan kanban dalam part
  pcs,             // k untuk kanban penuh, remainderPcs untuk parsial
  durationSeconds, // pcs × cycleTimeSeconds
  deadline
}
```

### 12.3 Alokasi satu hari yang muat di kapasitas

Jika total detik `T <= kapasitas maksimum`:

1. Hitung target S1/S2 dari bagian 11.
2. Gunakan subset-sum dinamis atas beban S1 dalam satuan detik:
   - `reachable[s]` = ada kombinasi unit dengan total detik S1 = `s`;
   - simpan parent untuk rekonstruksi unit;
   - feasible bila `s <= capS1` dan `T - s <= capS2`.
3. Pilih `s` feasible dengan biaya fase terkecil:
   - normal: `|(480 - s) - (420 - (T - s))|`;
   - overtime `R <= 50`: `|(T - s) - 420|` dengan syarat S2 tidak overtime
     bila masih ada kombinasi feasible;
   - overtime `R > 50`: `|(680 - s) - (570 - (T - s))|`.
4. Jika tidak ada kombinasi memenuhi syarat fase, longgarkan syarat fase dan
   tandai `KANBAN_FORCED_OVERTIME`.
5. Tie-break bila biaya fase sama:
   - overtime total lebih kecil;
   - shift penerima unit terakhir memiliki `totalSpareMinutes` lebih besar;
   - S1;
   - urutan unit deterministik (`partNumber`, `sequence`).

Subset-sum ini mengevaluasi kombinasi kanban seluruh part, bukan membulatkan
setiap part secara independen.

### 12.4 Alokasi saat overload

Jika `M` pada satu tanggal melebihi kapasitas maksimum tanggal itu:

1. Hitung kelebihan: `excess = M − kapasitasMaksimum`.
2. Pilih subset unit yang dikeluarkan ke backlog dengan aturan:
   - total durasi subset `>= excess`, dan
   - jumlah pcs pada subset **minimum**, dan
   - tidak ada unit yang dipecah.
   Gunakan DP/knapsack atas durasi (detik) dengan biaya pcs. Ini menggantikan
   urutan rasio sederhana karena tujuan prioritas 5 adalah meminimalkan pcs
   yang tidak teralokasi.
3. Jalankan subset-sum pada unit sisa untuk menyeimbangkan sisa waktu shift.
4. Local search: tukar unit backlog dengan unit teralokasi bila jumlah pcs
   teralokasi naik dan kapasitas tetap feasible.
5. Catat backlog per unit nyata (part, kanban, pcs, menit), bukan pcs karangan.
6. Jumlah menit backlog = `excess` atau lebih; sisa kelebihan setelah unit utuh
   dihitung adalah batas keterbatasan kanban, bukan rounding error.

Ini heuristik deterministik, bukan solusi optimal global. Tujuannya memaksimalkan
pcs teralokasi dan menjaga keseimbangan. Test golden case wajib mengunci hasil.

Contoh konsekuensi: kelebihan 50 menit dengan unit F (10 menit/10 pcs) dan
G (40 menit/20 pcs). Pilihan yang meminimalkan pcs backlog adalah 1 unit G +
1 unit F = 50 menit, 30 pcs. Bukan 2 unit G (80 menit, 40 pcs) dan bukan
5 unit F (50 menit, 50 pcs).

### 12.5 Keterbatasan kombinasi Kanban

Kanban utuh dapat memaksa overtime walaupun `M <= 900`, contoh:

```text
S1 normal 480, S2 normal 420, satu-satunya kombinasi 500 + 300
```

Jika tidak ada kombinasi normal yang feasible, sistem memakai overtime dan
menandai `KANBAN_FORCED_OVERTIME`. Kanban tidak dipecah untuk menghindari kondisi
ini. Kondisi harus terlihat di UI dan laporan.

### 12.6 Tie-break final

Urutan, dari yang paling menentukan:

1. Biaya fase terkecil (selisih sisa normal, atau selisih sisa overtime).
2. Total overtime lebih kecil.
3. Pindahkan unit ke shift dengan `totalSpareMinutes` lebih besar.
4. S1 bila masih sama.
5. `partNumber` ascending.
6. `sequence` ascending; kanban penuh sebelum parsial.

Tie-break hanya dipakai bila semua kriteria di atasnya sama. Implementasi wajib
memakai urutan ini agar input sama menghasilkan output sama.

---

## 13. Definisi sisa kapasitas

Jangan memakai satu field `spareMinutes` untuk semua arti.

Untuk setiap shift:

```text
normalUsedMinutes     = min(beban, kapasitasNormal)
normalSpareMinutes    = kapasitasNormal - normalUsedMinutes
overtimeUsedMinutes   = max(0, beban - kapasitasNormal)
overtimeSpareMinutes  = kapasitasOvertime - overtimeUsedMinutes
totalSpareMinutes     = kapasitasMaksimum - beban
```

Field yang disimpan:

| Field | Arti |
|---|---|
| `normalMinutes` | menit normal yang benar-benar dipakai |
| `overtimeMinutes` | menit overtime yang benar-benar dipakai |
| `normalSpareMinutes` | sisa kapasitas normal |
| `overtimeSpareMinutes` | sisa kapasitas overtime |
| `totalSpareMinutes` | sisa kapasitas maksimum |
| `referenceShiftMinutes` | beban aktual shift untuk perbandingan |

Contoh `M = 600`, S1 330, S2 270:

| Ukuran | S1 | S2 |
|---|---:|---:|
| Normal used | 330 | 270 |
| Normal spare | 150 | 150 |
| Overtime used | 0 | 0 |
| Overtime spare | 200 | 150 |
| Total spare | 350 | 300 |

Sisa normal seimbang. Sisa overtime tidak sama karena kapasitas overtime berbeda.
Sisa total juga tidak sama karena kapasitas maksimum berbeda 110 menit.
Jangan menyamakan ketiganya.

Contoh `M = 1.000`, S1 555, S2 445:

| Ukuran | S1 | S2 |
|---|---:|---:|
| Normal used | 480 | 420 |
| Normal spare | 0 | 0 |
| Overtime used | 75 | 25 |
| Overtime spare | 125 | 125 |
| Total spare | 125 | 125 |

---

## 14. Status, revisi, idempotensi, dan antrean ganda

### 14.1 Status

```text
Draft → Calculated → Approved → Released
   └────────┴───────────┴──────────→ Cancelled
```

| Transisi | Syarat |
|---|---|
| Draft → Calculated | input lengkap, kalkulasi selesai |
| Calculated → Approved | tanpa `MASTER_DATA_MISSING`; overload disetujui eksplisit |
| Approved → Released | flag aktif, queue dibuat, idempotent |
| Draft/Calculated/Approved → Cancelled | alasan wajib |
| Released → revisi | plan lama tetap Released |

### 14.2 Revisi

- `planNumber` tetap; `revision` bertambah.
- Revisi baru menyimpan `previousRevisionId`.
- Revisi lama tidak diubah.
- Queue lama tetap menunjuk plan, revisi, dan day asalnya.
- Revisi baru tidak boleh membuat double production.

### 14.3 Rekonsiliasi sebelum revisi baru dirilis

Revisi tidak boleh menyebabkan queue duplikat, demand diproduksi dua kali,
Store Out ganda, Store In ganda, atau demand customer hilang.

Status queue dari revisi lama dan tindakannya:

| Status queue lama | Sudah print? | Stok | Tindakan sebelum release revisi |
|---|---|---|---|
| Belum diproses | belum | belum berubah | cancel dengan audit + alasan |
| Sudah print, belum finalize | ya | Store Out sudah terjadi | pertahankan; hitung sebagai terpenuhi |
| Selesai / Store In | ya | Store In sudah terjadi | pertahankan; hitung sebagai terpenuhi |
| Dibatalkan | — | tidak berubah | tidak dihitung sebagai terpenuhi |

Langkah wajib:

1. Kumpulkan queue revisi lama beserta status print, scan, dan ledger.
2. Hitung qty yang sudah benar-benar terpenuhi (scan/Store In selesai).
3. Hitung qty yang masih terbuka (belum print).
4. Demand revisi baru dikurangi qty terpenuhi sebelum membuat queue.
5. Queue terbuka dibatalkan secara eksplisit dengan audit, bukan dihapus.
6. Buat queue baru hanya untuk kebutuhan yang belum tercakup.
7. Tandai setiap selisih dan alasan rekonsiliasi di audit.
8. Jangan menimpa `CollectPlan` counter scan.
9. Verifikasi pasca-release: total pcs terpenuhi + backlog = demand customer.

Aturan anti-dobel:

- Release tidak boleh membuat queue baru untuk pcs yang sudah Store In.
- Store Out hanya dari scan; Store In hanya dari print finalize.
- Idempotensi `queue.releaseKey` mencegah dua queue untuk unit yang sama.
- Rekonsiliasi berjalan dalam transaksi yang sama dengan release revisi.
- Jika rekonsiliasi gagal, release dibatalkan seluruhnya.

A-09 masih **Proposed**, menunggu keputusan final pengguna.

### 14.4 Idempotensi

```text
day.releaseKey = planId : revision : lineId : productionDate : targetShift
queue.releaseKey = day.releaseKey : sequence
```

- `day.releaseKey` unik.
- `queue.releaseKey` unik.
- Release kedua mengembalikan hasil yang sama, bukan queue baru.
- Release satu transaksi per plan.
- Release menulis `releasedAt`, `releasedById`, audit.

### 14.5 Feature flag Stage 6–7

Risiko: sampai Stage 7, collect scan masih membuat queue otomatis. Jika Stage 6
juga membuat queue, terjadi antrean ganda.

Flag yang dirancang:

```text
weekly-plan-release-mode = disabled | dry-run | enabled
collect-queue-mode       = legacy | store-out-only
```

Aturan:

- Default: `disabled` dan `legacy`.
- `dry-run`: hitung dan tampilkan rencana release tanpa menulis queue.
- `enabled`: hanya boleh bila `collect-queue-mode = store-out-only`.
- Release operasional ditolak (409) bila salah satu syarat tidak terpenuhi.
- Stage 6 hanya menyiapkan API dan test terisolasi; release operasional belum aktif.

### 14.6 Urutan cutover

1. Deploy kode dengan flag `disabled`/`legacy`.
2. Jalankan test release di database uji terisolasi.
3. Aktifkan `collect-queue-mode = store-out-only`; verifikasi scan tetap Store Out
   tepat sekali dan tidak membuat queue.
4. Aktifkan `weekly-plan-release-mode = enabled`.
5. Release plan pertama; monitor queue dan print.
6. Rollback: matikan release, kembalikan collect mode ke `legacy`.
   Queue yang sudah dirilis tetap tersimpan; batalkan yang belum dicetak dengan audit.

### 14.7 Store Out dan relasi scan ke queue

- Sebelum Stage 7: scan collect melakukan Store Out dan membuat queue (alur lama).
- Setelah Stage 7: scan collect hanya Store Out.
- Scan mencocokkan kanban ke `QueueItem` hasil release melalui identitas kanban.
- `KanbanScanEvent.queueItemId` mencatat relasi bila cocok.
- Store Out tetap satu kali lewat ledger dan idempotency yang ada.
- Release tidak pernah melakukan Store Out.

### 14.7a Usulan scan tanpa QueueItem (Proposed, A-12)

Rekomendasi yang **belum disetujui** untuk kanban yang tidak cocok dengan queue
hasil weekly plan:

1. Catat sebagai `Unplanned Collect` dengan status dan alasan eksplisit.
2. Store Out tetap dilakukan sekali melalui ledger dan idempotency.
3. Stok tidak cukup tetap ditolak; `Unplanned Collect` bukan jalan melewati
   validasi stok.
4. Tidak membuat `QueueItem`.
5. Simpan referensi part, kanban, qty, shift, waktu, operator, dan alasan.
6. Tampilkan dalam laporan rekonsiliasi actual collect versus weekly plan:
   planned, matched, unplanned, dan selisih.
7. Idempotency memakai kunci scan yang sudah ada, sehingga retry tidak menggandakan
   Store Out atau `Unplanned Collect`.

Status: **Proposed**. Pilihan reject total tetap terbuka sampai pengguna
memutuskan.

### 14.8 Rollback

- Rollback flag tidak menghapus histori.
- Queue released yang belum dicetak: cancel dengan audit.
- Queue yang sudah tercetak/Store In: pertahankan.
- Scan event dan ledger tidak dihapus.
- `CollectPlan` counter tidak dikembalikan dengan SQL manual.

---

## 15. Rancangan database (belum migration)

### 15.1 Relasi yang dipilih

Plan tidak memiliki relasi langsung `days`. Hari diakses melalui line:

```text
WeeklyProductionPlan.lines[] → WeeklyProductionPlanLine.days[]
```

Alasan: `WeeklyProductionPlanDay` sudah memiliki `lineId`; menambah `planId`
langsung akan menduplikasi foreign key dan membuka kemungkinan line dan plan
tidak konsisten.

### 15.2 Model

```prisma
model WeeklyProductionPlan {
  id                 String   @id @default(cuid())
  planNumber         String
  revision           Int      @default(1)
  periodStart        DateTime @db.Date
  periodEnd          DateTime @db.Date
  productionStart    DateTime @db.Date
  productionEnd      DateTime @db.Date
  workingDays        Int
  status             String
  previousRevisionId String?  @unique
  previousRevision   WeeklyProductionPlan?  @relation("PlanRevision", fields: [previousRevisionId], references: [id])
  nextRevision       WeeklyProductionPlan?  @relation("PlanRevision")
  shift1NormalMinutes     Int @default(480)
  shift1OvertimeMinutes   Int @default(200)
  shift2NormalMinutes     Int @default(420)
  shift2OvertimeMinutes   Int @default(150)
  hasOverload        Boolean  @default(false)
  notes              String?
  createdById        String?
  approvedById       String?
  releasedById       String?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt
  approvedAt         DateTime?
  releasedAt         DateTime?
  lines              WeeklyProductionPlanLine[]
  @@unique([planNumber, revision])
  @@index([status])
}

model WeeklyProductionPlanLine {
  id                     String @id @default(cuid())
  planId                 String
  plan                   WeeklyProductionPlan @relation(fields: [planId], references: [id])
  partNumber             String
  model                  String
  line                   String
  customerCollectQty     Int
  availableStockPcs      Int
  safetyStockPcs         Int
  netRequirementPcs      Int
  qtyPerKanban           Int
  qtyPerKanbanSource     String
  kanbanRequired         Int
  cycleTimeSeconds       Float
  cycleTimeUnit          String @default("seconds_per_piece")
  totalProductionSeconds Float
  totalProductionMinutes Float
  remainderPcs           Int
  masterDataStatus       String
  masterDataIssues       Json?
  days                   WeeklyProductionPlanDay[]
  @@unique([planId, partNumber])
}

model WeeklyProductionPlanDay {
  id                       String @id @default(cuid())
  lineId                   String
  line                     WeeklyProductionPlanLine @relation(fields: [lineId], references: [id])
  productionDate           DateTime @db.Date
  targetShift              Int
  plannedQtyPcs            Int
  plannedKanban            Int
  partialPcs               Int @default(0)
  plannedProductionSeconds Float
  plannedProductionMinutes Float
  normalMinutes            Int
  overtimeMinutes          Int
  normalSpareMinutes       Int
  overtimeSpareMinutes     Int
  totalSpareMinutes        Int
  overloadMinutes          Int @default(0)
  backlogPcs               Int @default(0)
  allocationStatus         String
  releaseKey               String? @unique
  releasedAt               DateTime?
  @@unique([lineId, productionDate, targetShift])
}
```

### 15.3 Perubahan model lama (Stage 6)

`QueueItem`:

```prisma
weeklyPlanId       String?
weeklyPlanRevision Int?
weeklyPlanDayId    String?
releaseKey         String? @unique
```

`CollectPlan`:

```prisma
weeklyPlanDayId    String?
weeklyPlanRevision Int?
```

Semua field baru nullable.

### 15.4 Constraint dan histori

- `WeeklyProductionPlan(planNumber, revision)` unik.
- `WeeklyProductionPlan.previousRevisionId` unik: satu revisi hanya punya satu
  penerus langsung.
- Service menolak self-reference dan siklus revisi.
- `WeeklyProductionPlanLine(planId, partNumber)` unik.
- `WeeklyProductionPlanDay(lineId, productionDate, targetShift)` unik.
- `WeeklyProductionPlanDay.releaseKey` unik.
- `QueueItem.releaseKey` unik; satu queue per kanban.
- `CollectPlan` unique lama dipertahankan.
- Queue lama menyimpan `weeklyPlanId`, `weeklyPlanRevision`, `weeklyPlanDayId`
  sehingga histori tetap terlacak.
- Tidak ada cascade delete pada plan yang sudah Released.

---

## 16. Hubungan WeeklyProductionPlan, CollectPlan, QueueItem, Stock Ledger

```text
WeeklyProductionPlan
  └─ Line (part, snapshot Master Data)
       └─ Day (tanggal + shift, kanban, menit)
            ├─ CollectPlan (planPcs aktual scan, di-upsert saat release)
            └─ QueueItem (satu per kanban, dibuat saat release)
                 ├─ KanbanScanEvent (saat scan)
                 └─ QueuePrintJob → Store In
Stock Ledger
  └─ berubah saat scan (Store Out) dan print finalize (Store In)
```

Aturan:

1. Weekly plan adalah rencana; `CollectPlan` tetap data operasional scan.
2. Release meng-upsert `CollectPlan` untuk tanggal + shift + line + part.
3. Counter scan tidak ditimpa.
4. `CollectPlan` terhubung menyimpan `weeklyPlanDayId` dan revision.
5. `CollectPlan` bukan sumber kedua perhitungan.
6. Sebelum Stage 7, scan tetap membuat queue dan Store Out.
7. Setelah Stage 7, scan hanya Store Out; queue dari release.
8. Approve/release tidak mengubah stok.
9. Perubahan stok lewat ledger:
   - Store Out saat scan: `Collect Pickup`.
   - Store In saat print finalize.
   - Adjustment baseline Stage 2: `Adjustment` + audit.
10. Jika stok berubah antara kalkulasi dan release, tandai `STOCK_STALE`.

---

## 17. API yang dirancang

| Method | Path | Peran | Fungsi |
|---|---|---|---|
| GET | `/api/production/weekly-plans` | admin, leader, management | daftar |
| GET | `/api/production/weekly-plans/:id` | admin, leader, management | detail |
| POST | `/api/production/weekly-plans` | admin | Draft |
| PATCH | `/api/production/weekly-plans/:id` | admin | ubah Draft |
| POST | `/api/production/weekly-plans/:id/calculate` | admin | hitung |
| POST | `/api/production/weekly-plans/:id/approve` | admin | approve |
| POST | `/api/production/weekly-plans/:id/release` | admin | release, flag-gated |
| POST | `/api/production/weekly-plans/:id/cancel` | admin | cancel |
| POST | `/api/production/weekly-plans/:id/revise` | admin | revisi baru |

Semua aksi tulis menulis `AuditLog`. Validasi memakai Zod. Perhitungan di service.

---

## 18. UI yang dirancang

1. Daftar Weekly Plan.
2. Input Plan: customer collect, tanggal produksi, working days, shift aktif.
3. Hasil kalkulasi per part.
4. Matriks harian tanggal × shift.
5. Approval dengan warning dan alasan override.
6. Release dengan dry-run dan konfirmasi.
7. Tampilan backlog dan deadline.

Ketentuan:

- Tema oranye WPC.
- Satuan selalu ditulis: detik/pcs, menit, pcs, kanban.
- Part `MASTER_DATA_MISSING` diberi label merah dan tautan Master Data.
- Overload menampilkan menit dan pcs tidak teralokasi.
- Tidak ada perhitungan di React.
- Angka berasal dari API dan snapshot.

---

## 19. Contoh perhitungan manual

Nilai cycle time dan kanban adalah ilustrasi. Implementasi memakai database.

Konstanta:

```text
S1 normal 480, OT 200, max 680
S2 normal 420, OT 150, max 570
total normal 900, total max 1.250
```

### Contoh 1 — Normal 200 menit/hari

Input:

- Part A, cycle time 60 detik/pcs (1 menit/pcs).
- Customer collect 1.000 pcs.
- 5 hari kerja, kedua shift.
- Qty per kanban 10 pcs → 100 kanban, tanpa sisa.
- Beban per hari 200 pcs = 200 menit.

Target:

```text
targetS1 = (200 + 60) / 2 = 130
targetS2 = (200 - 60) / 2 = 70
```

Unit per hari 20 kanban × 10 menit. Target 130/70 tercapai tepat:

```text
S1 = 13 kanban = 130 menit
S2 = 7 kanban  = 70 menit
```

Hasil per hari:

| Ukuran | S1 | S2 |
|---|---:|---:|
| Kanban | 13 | 7 |
| Pcs | 130 | 70 |
| Production minutes | 130 | 70 |
| Normal minutes | 130 | 70 |
| Overtime minutes | 0 | 0 |
| Normal spare | 350 | 350 |
| Overtime spare | 200 | 150 |
| Total spare | 550 | 500 |

Selisih sisa normal: `|350 − 350| = 0`.
Pcs/kanban tidak teralokasi: 0.
Mingguan: 5 × 130/70 = 650/350 pcs, total 1.000 pcs, 100 kanban.

### Contoh 2 — Overtime 1.000 menit/hari

Input:

- Part B, cycle time 60 detik/pcs.
- Customer collect 5.000 pcs.
- 5 hari kerja, kedua shift.
- Qty per kanban 5 pcs → 1.000 kanban, tanpa sisa.
- Beban per hari 1.000 pcs = 1.000 menit.

Target:

```text
R   = 1.000 - 900 = 100
OT1 = (100 + 50) / 2 = 75
OT2 = (100 - 50) / 2 = 25
S1  = 480 + 75 = 555
S2  = 420 + 25 = 445
```

Unit per hari 200 kanban × 5 menit. Target tercapai tepat:

```text
S1 = 111 kanban = 555 menit
S2 = 89 kanban  = 445 menit
```

Hasil per hari:

| Ukuran | S1 | S2 |
|---|---:|---:|
| Kanban | 111 | 89 |
| Pcs | 555 | 445 |
| Production minutes | 555 | 445 |
| Normal minutes | 480 | 420 |
| Overtime minutes | 75 | 25 |
| Normal spare | 0 | 0 |
| Overtime spare | 125 | 125 |
| Total spare | 125 | 125 |

Selisih sisa overtime: `|125 − 125| = 0`.
Pcs/kanban tidak teralokasi: 0.
Mingguan: 5 × 555/445 = 2.775/2.225 pcs, total 5.000 pcs, 1.000 kanban.

### Contoh 3 — Overload 2.000 menit/hari

Input:

- Part C, cycle time 60 detik/pcs.
- Customer collect 10.000 pcs.
- 5 hari kerja, kedua shift.
- Qty per kanban 10 pcs → 1.000 kanban.
- Beban per hari 2.000 pcs = 2.000 menit.

Kapasitas maksimum 680/570. Target:

```text
S1 = 680
S2 = 570
overload = 2.000 - 1.250 = 750 menit/hari
```

Hasil per hari:

| Ukuran | S1 | S2 | Backlog |
|---|---:|---:|---:|
| Kanban | 68 | 57 | 75 |
| Pcs | 680 | 570 | 750 |
| Production minutes | 680 | 570 | 750 |
| Normal minutes | 480 | 420 | — |
| Overtime minutes | 200 | 150 | — |
| Normal spare | 0 | 0 | — |
| Overtime spare | 0 | 0 | — |
| Total spare | 0 | 0 | — |

Selisih sisa overtime: 0.
Mingguan: teralokasi 625 kanban = 6.250 pcs; backlog 375 kanban = 3.750 pcs.
Release hanya untuk 625 kanban; backlog tetap tercatat.

Jika hanya S1 aktif: teralokasi 680 pcs/hari; backlog 1.320 pcs/hari.

### Contoh 4 — Tidak habis dibagi, kanban parsial 5 pcs

Input:

- Part D, cycle time 60 detik/pcs.
- Customer collect 1.005 pcs.
- Qty per kanban 10 pcs.
- 5 hari kerja, kedua shift.

Hasil:

```text
fullKanban     = floor(1.005 / 10) = 100
remainderPcs   = 5
kanbanRequired = 101
totalMinutes   = 1.005
```

Pembagian:

```text
Hari 1–4: 20 kanban penuh = 200 pcs = 200 menit/hari
Hari 5  : 20 kanban penuh + 5 pcs parsial = 205 menit
```

M di sini per tanggal: hari 1–4 `M = 200`, hari 5 `M = 205`. Bukan total 1.005.

Hari 1–4, target `(200 ± 60)/2` = 130/70, tercapai 13/7 kanban:

| Hari | S1 menit | S2 menit | Normal spare S1 | Normal spare S2 | Selisih |
|---|---:|---:|---:|---:|---:|
| 1–4 | 130 | 70 | 350 | 350 | 0 |

Hari 5, `M = 205`:

```text
targetS1 = (205 + 60) / 2 = 132,5
targetS2 = (205 - 60) / 2 = 72,5
targetS1 + targetS2 = 205 = M tanggal itu
```

Unit hari 5: 20 kanban penuh × 10 menit + 1 parsial 5 menit.
Evaluasi kombinasi kanban utuh:

| S1 | S2 | S1 menit | S2 menit | Normal spare S1 | Normal spare S2 | Selisih |
|---|---|---:|---:|---:|---:|---:|
| 13 penuh + parsial | 7 penuh | 135 | 70 | 345 | 350 | **5** |
| 13 penuh | 7 penuh + parsial | 130 | 75 | 350 | 345 | **5** |
| 14 penuh | 6 penuh + parsial | 140 | 65 | 340 | 355 | 15 |
| 12 penuh + parsial | 8 penuh | 125 | 80 | 355 | 340 | 15 |

Dua kombinasi berselisih 5 menit. Tie-break bagian 12.6: overtime sama (0),
lalu unit terakhir ke shift dengan total spare lebih besar. Total spare
S1 = 680 − 135 = 545; S2 = 570 − 70 = 500. Jadi parsial masuk S1:

| Ukuran | S1 | S2 |
|---|---:|---:|
| Kanban | 13 penuh + 1 parsial | 7 |
| Pcs | 135 | 70 |
| Production minutes | 135 | 70 |
| Normal minutes | 135 | 70 |
| Overtime minutes | 0 | 0 |
| Normal spare | 345 | 350 |
| Overtime spare | 200 | 150 |
| Total spare | 545 | 500 |

Selisih sisa normal 5 menit adalah minimum yang mungkin dengan unit 10 menit
dan parsial 5 menit. Parsial 5 pcs tetap satu label dan tidak hilang.

Verifikasi total sebelum menyimpulkan backlog 0:

```text
Pcs    : 4 × 200 + 205 = 1.005  = demand
Menit  : 4 × 200 + 205 = 1.005
Kanban : 4 × 20 + (13 + 1 + 7) = 80 + 21 = 101 = 100 penuh + 1 parsial
S1     : 4 × 130 + 135 = 655
S2     : 4 × 70  + 70  = 350
S1 + S2 = 1.005
Backlog : 0  (baru sah setelah penjumlahan di atas)
```

### Contoh 5 — Enam Kanban, evaluasi keseimbangan (bukan 3:3)

Input satu hari:

- Part E, cycle time 30 detik/pcs (0,5 menit/pcs).
- Qty per kanban 39 pcs.
- 6 kanban = 234 pcs.
- `M = 234 × 0,5 = 117 menit`.
- Kedua shift.

Target:

```text
targetS1 = (117 + 60) / 2 = 88,5
targetS2 = (117 - 60) / 2 = 28,5
```

Setiap kanban = `39 × 0,5 = 19,5 menit`.

Evaluasi semua pembagian kanban utuh:

| S1 kanban | S2 kanban | S1 menit | S2 menit | Normal spare S1 | Normal spare S2 | Selisih |
|---:|---:|---:|---:|---:|---:|---:|
| 3 | 3 | 58,5 | 58,5 | 421,5 | 361,5 | 60,0 |
| 4 | 2 | 78,0 | 39,0 | 402,0 | 381,0 | 21,0 |
| 5 | 1 | 97,5 | 19,5 | 382,5 | 400,5 | **18,0** |
| 6 | 0 | 117,0 | 0,0 | 363,0 | 420,0 | 57,0 |

Pilihan terbaik adalah **5:1**, bukan 3:3:

| Ukuran | S1 | S2 |
|---|---:|---:|
| Kanban | 5 | 1 |
| Pcs | 195 | 39 |
| Production minutes | 97,5 | 19,5 |
| Normal minutes | 97,5 | 19,5 |
| Overtime minutes | 0 | 0 |
| Normal spare | 382,5 | 400,5 |
| Overtime spare | 200 | 150 |
| Total spare | 582,5 | 550,5 |

Selisih sisa normal minimum dengan kanban utuh: 18 menit. Target ideal 88,5/28,5
tidak bisa dicapai karena setiap unit 19,5 menit. Kanban tidak dipecah.

### Contoh 6 — Rebalancing multi-part dengan Kanban utuh

Input dua part pada **satu tanggal produksi**:

- Part F: 500 pcs, cycle time 60 detik, qty kanban 10 pcs.
  Unit = 10 menit/10 pcs; total 50 unit = 500 menit.
- Part G: 400 pcs, cycle time 120 detik, qty kanban 20 pcs.
  Unit = 40 menit/20 pcs; total 20 unit = 800 menit.

Total tanggal itu:

```text
M = 500 + 800 = 1.300 menit
kapasitas maksimum tanggal = 680 + 570 = 1.250 menit
backlog minimum = 1.300 - 1.250 = 50 menit
```

`M = 1.300` adalah workload aktual tanggal itu. Memindahkan kanban **antarshift**
tidak mengurangi M dan tidak menghilangkan backlog.

Pilih unit yang masuk backlog dengan meminimalkan pcs, total durasi `>= 50`:

| Backlog | Menit | Pcs |
|---|---:|---:|
| 5 kanban F | 50 | 50 |
| 2 kanban G | 80 | 40 |
| 1 kanban G + 1 kanban F | 50 | **30** |

Pilihan: **1 kanban G + 1 kanban F = 50 menit, 30 pcs**. Ini memenuhi kelebihan
tepat 50 menit dengan pcs backlog paling sedikit.

Hasil tanggal itu:

```text
F teralokasi = 49 unit = 490 pcs = 490 menit
G teralokasi = 19 unit = 380 pcs = 760 menit
M teralokasi = 1.250 menit
Backlog      = 1 kanban G (20 pcs) + 1 kanban F (10 pcs) = 30 pcs, 50 menit
```

Alokasi shift, `M = 1.250` (fase overtime penuh):

```text
R   = 350
OT1 = (350 + 50) / 2 = 200  -> S1 = 680
OT2 = (350 - 50) / 2 = 150  -> S2 = 570
```

Pembagian valid dengan kanban utuh:

```text
S1: 17 kanban G = 340 pcs = 680 menit
S2: 49 kanban F + 2 kanban G = 490 + 40 = 530 pcs = 570 menit
```

| Ukuran | S1 | S2 | Backlog |
|---|---:|---:|---:|
| Kanban | 17 | 51 | 2 |
| Pcs | 340 | 530 | 30 |
| Production minutes | 680 | 570 | 50 |
| Normal minutes | 480 | 420 | — |
| Overtime minutes | 200 | 150 | — |
| Normal spare | 0 | 0 | — |
| Overtime spare | 0 | 0 | — |

Verifikasi:

```text
F: 490 teralokasi + 10 backlog = 500 pcs
G: 380 teralokasi + 20 backlog = 400 pcs
Total: 870 teralokasi + 30 backlog = 900 pcs
Menit: 1.250 teralokasi + 50 backlog = 1.300
```

Backlog dicatat per unit nyata: 1 kanban G dan 1 kanban F. Bukan 25 atau 50 pcs
tanpa dasar packaging.

Catatan: memindahkan 1 kanban G + 1 kanban F ke **tanggal lain** hanya sah bila
tanggal tujuan punya sisa kapasitas dan masih `<= deadline`. Saat itu terjadi,
`M` tanggal asal turun menjadi 1.250 dan `M` tanggal tujuan naik 50. Total
mingguan tetap 1.300 menit. Tanpa tanggal tujuan yang feasible, backlog 50 menit
tetap ada dan tidak boleh ditulis 0.

### Contoh 7 — Load leveling antarhari (bukan overload)

Input dua tanggal:

- Tanggal A: `M = 600` menit.
- Tanggal B: `M = 200` menit.

Tidak ada tanggal yang melebihi 1.250. Namun selisih 400 menit lebih besar dari
satu unit kanban terbesar. Sistem menandai `LOAD_IMBALANCE` dan mencoba
memindahkan kanban utuh dari A ke B bila deadline dan kapasitas mengizinkan.
Jika tidak ada unit yang bisa dipindah, warning tetap tampil. Ini bukan overload.

---

## 20. Rencana test Stage 4

Unit test engine:

1. Target normal `(M+60)/2` dan `(M−60)/2`.
2. Kasus `M < 60`: S1 lebih dulu.
3. Target overtime `R <= 50` dan `R > 50`.
4. Batas 680/570 dan overload.
5. Definisi empat jenis spare.
6. Konversi detik ke menit.
7. Kanban penuh dan parsial.
8. Subset-sum memilih kombinasi kanban terbaik.
9. Kanban tidak dipecah antarshift.
10. `KANBAN_FORCED_OVERTIME`.
11. Load leveling antarhari.
12. Backlog `DEADLINE_MISSED` dan `NO_FEASIBLE_DATE`.
13. Rebalancing hanya kanban utuh.
14. Total pcs/kanban tetap.
15. Determinisme dan tie-break.
16. Kalender dan hari libur.
17. Feature flag release.
18. Release idempotent.
19. Rekonsiliasi revisi.
20. Stock buffer mengikuti keputusan A-02 (test ditunda sampai dijawab).
21. `M` dihitung per tanggal, bukan per minggu; hari non-working kapasitas 0.
22. Overload dihitung per tanggal.
23. Backlog memilih unit dengan pcs minimum, bukan rasio sederhana.
24. Contoh 4 total 1.005 pcs dan backlog 0 hanya setelah penjumlahan.
25. Contoh 6 `M = 1.300` menghasilkan backlog 50 menit / 30 pcs.
26. Usulan A-06 "satu hari kerja sebelumnya" menghasilkan 11–17 Desember.
27. `Unplanned Collect` tidak membuat queue dan tetap Store Out sekali.
28. Rekonsiliasi: queue selesai tidak dibuat ulang.

Integration test:

1. Dua panggilan release menghasilkan satu set queue.
2. Queue lama tetap menunjuk revisi lama.
3. Release ditolak saat flag `disabled`.
4. Release ditolak saat collect masih `legacy`.
5. `CollectPlan` counter tidak ditimpa.
6. Audit approve/release/cancel/revise.
7. Permission admin/leader/management.
8. Release tidak mengubah stok.

---

## 21. Konsistensi dengan source code

| Desain | Kondisi aktual | Tindakan |
|---|---|---|
| Cycle time per part | field dan endpoint ada | isi Master Data |
| Satuan detik/pcs | UI sudah menulis detik/pcs | konsisten |
| Efisiensi 85% | hanya tampilan target/jam | belum dipakai; A-08 |
| Qty kanban prioritas | `resolveQtyPerKanban` benar | pakai ulang |
| Kanban label | `calcPlanKanban` ceil | pakai untuk label |
| Kapasitas S1 200 | DB berisi 9 menit | koreksi terkontrol |
| Kapasitas S2 150 | DB benar | pertahankan |
| Shift scan | hard-code 07:30–20:29 / 20:30–07:29 | jangan ubah |
| `CollectPlan` | `collectDate`, `deliveryDate`, `period` ada | semantics belum jelas |
| Queue per kanban | satu scan = satu queue | cocok untuk release |
| Store Out/In | ledger dan idempotent | jangan ubah |
| Audit shift | route shift belum audit | tambah saat koreksi |
| Adjustment stok | leader masih diizinkan | ubah ke admin (Q-06) |
| `ScheduleItem` | tanpa tanggal | tidak dipakai |
| Feature flag | belum ada | Stage 6–7 |

---

## 22. Asumsi dan keputusan yang masih menunggu

| ID | Status | Isi | Tindakan |
|---|---|---|---|
| A-01 | **Keputusan bisnis final, data belum selaras** | S1 200 menit; sel Excel 213 menit; DB 9 menit | selaraskan workbook/seed/config secara terkontrol; jangan seed sekarang |
| A-02 | **Blocker, menunggu keputusan pengguna** | arti buffer 4 jam; `safetyStock` = 15% maxStore bukan 4 jam; `buffer` = 0; `InventoryLocation` tanpa field jam | Stage 2 menunggu jawaban; jangan buat formula |
| A-03 | Proposed | kedua shift default; Admin boleh batasi | minta persetujuan |
| A-04 | Proposed | kanban utuh tidak dipecah; parsial satu unit | minta persetujuan |
| A-05 | Proposed | approve overload dengan alasan; release hanya teralokasi | minta persetujuan |
| A-06 | **Blocker, menunggu keputusan pengguna** | offset tanggal; usulan "satu hari kerja sebelumnya" ada di 9.3a, status Proposed | jangan aktifkan sebelum Accepted |
| A-07 | Proposed | hanya Admin boleh ubah cycle time | minta persetujuan |
| A-08 | **Menunggu konfirmasi** | arti cycle time dan efisiensi 85% | jangan terapkan 85% |
| A-09 | Proposed | rekonsiliasi queue lama sebelum revisi baru | minta persetujuan |
| A-10 | Proposed | satu plan semua part Assy Robot G | minta persetujuan |
| A-11 | Proposed | periode collect dari input Admin + calendar | minta persetujuan |
| A-12 | **Blocker Stage 7, Proposed** | scan tanpa queue: `Unplanned Collect`, Store Out sekali, tanpa QueueItem | minta persetujuan; reject total masih terbuka |

Catatan A-01: ini bukan pertanyaan bisnis. Nilai resmi sudah 200 menit. Yang
belum adalah penyelarasan sumber data. Jangan menjalankan seed atau mengubah
database pada Stage 1.

Catatan A-02: `safetyStock` 15% maxStore **tidak otomatis** sama dengan buffer
4 jam. Belum ada formula final. Jangan membuat nilai stok berdasarkan asumsi.

Catatan A-06: usulan "satu hari kerja sebelumnya" hanya **Proposed**. Belum
Accepted. Jangan menetapkan offset kalender secara otomatis.

Catatan A-12: rekomendasi `Unplanned Collect` hanya **Proposed**. Belum
Accepted.

---

## 23. Mekanisme koreksi ShiftConfig

1. Catat nilai lama: `maxOvertimeMinutes = 9`.
2. Nilai resmi: 200 menit.
3. Ajukan perubahan; jangan eksekusi sekarang.
4. Update melalui endpoint Master Data atau skrip terkontrol.
5. Tulis `AuditLog`: nilai lama, nilai baru, alasan, pengguna.
6. Tidak membuat `LedgerEntry`; ini bukan transaksi stok.
7. Perbaiki seed: konversi pecahan hari memakai `× 1440`, atau simpan menit eksplisit.
8. Sel G4 workbook berisi `0,147916666666667` = 213 menit. Selaraskan menjadi
   representasi 200 menit (`200/1440 = 0,138888...`) atau sumber menit eksplisit.
9. Jalankan test konversi dan batas kapasitas setelah perbaikan.

---

## 24. REVIEW FINDINGS

### 24.1 Masalah yang ditemukan pada versi sebelumnya

| No | Masalah | Dampak |
|---|---|---|
| R-01 | Normal dibagi proporsional 480:420 | sisa normal tidak seimbang |
| R-02 | Overtime dibagi proporsional 200:150 | sisa overtime tidak seimbang |
| R-03 | Satu field `spareMinutes` | sisa normal, OT, dan total tercampur |
| R-04 | Alokasi per part dibulatkan independen | kombinasi kanban tidak dievaluasi |
| R-05 | Contoh 1 memakai target 106,67/93,33 | seharusnya 130/70 |
| R-06 | Contoh 2 memakai target 537,14/462,86 | seharusnya 555/445 |
| R-07 | Contoh 5 membagi 3:3 | 5:1 lebih seimbang |
| R-08 | Contoh 6 memindahkan 25/50 pcs | melanggar kanban utuh |
| R-09 | Stok memakai `store − safetyStock` tanpa dasar buffer | buffer 4 jam tidak jelas |
| R-10 | Tanggal produksi hanya "tidak melewati collect" | offset dan kalender tidak jelas |
| R-11 | Stage 6–7 berisiko queue ganda | belum ada flag/gate |
| R-12 | Plan punya `days` tanpa FK langsung | relasi Prisma tidak konsisten |
| R-13 | Rebalancing hanya memeriksa >1.250 | load imbalance harian tidak ditangani |

### 24.2 Koreksi yang dilakukan

- Rumus normal dan overtime diganti ke keseimbangan sisa waktu.
- Empat jenis spare dipisahkan.
- Algoritma diskrit kanban utuh ditambahkan.
- Load leveling antarhari ditambahkan.
- Tujuh contoh dihitung ulang dan diverifikasi.
- Stock buffer ditandai blocker.
- Aturan tanggal ditandai blocker.
- Feature flag Stage 6–7 ditambahkan.
- Relasi Prisma dibuat hierarkis.
- Status asumsi diperbaiki.

### 24.3 Perhitungan sebelum dan sesudah

| Kasus | Sebelum | Sesudah |
|---|---|---|
| M = 200 normal | S1 106,67; S2 93,33; spare 373,33/326,67 | S1 130; S2 70; spare 350/350 |
| M = 600 normal | S1 320; S2 280; spare 160/140 | S1 330; S2 270; spare 150/150 |
| M = 1.000 OT | S1 537,14; S2 462,86; OT spare 142,86/107,14 | S1 555; S2 445; OT spare 125/125 |
| 6 kanban × 19,5 | 3:3; spare diff 60 | 5:1; spare diff 18 |
| Rebalancing 50 menit | pindah 25/50 pcs | 1 kanban G + 1 kanban F = 30 pcs |

### 24.4 Keputusan yang masih menunggu pengguna

- A-02 buffer 4 jam.
- A-06 offset tanggal produksi.
- A-12 scan tanpa queue.
- A-03, A-04, A-05, A-07, A-08, A-09, A-10, A-11 berupa rekomendasi.

### 24.5 Risiko yang belum diselesaikan

1. Algoritma overload memakai heuristik, bukan optimum global.
2. Subset-sum dalam detik perlu batas ukuran input agar performa aman.
3. Data cycle time masih kosong di Master Data.
4. ShiftConfig S1 masih 9 menit.
5. Buffer 4 jam belum terdefinisi.
6. Offset tanggal belum ditetapkan.
7. Kebijakan scan tanpa queue belum ditetapkan.
8. Queue lama saat revisi butuh prosedur operasional, bukan hanya kode.

### 24.6 Temuan review final dan koreksi

| No | Masalah | Koreksi |
|---|---|---|
| R-14 | Contoh 6 menyatakan overload 0 setelah memindahkan kanban, padahal `M = 1.300` pada tanggal itu | hasil diubah: alokasi 1.250, backlog 50 menit = 1 kanban G + 1 kanban F = 30 pcs |
| R-15 | Contoh 4 tidak memperlihatkan verifikasi total, target 132,5/72,5 terlihat seperti total minggu | ditulis per tanggal; tabel kandidat; verifikasi 1.005 pcs/menit/101 kanban sebelum backlog 0 |
| R-16 | `M` tidak didefinisikan eksplisit sebagai beban per tanggal | bagian 10.1a ditambahkan: urutan mingguan ke harian, kapasitas per tanggal, hari non-working 0, overload per tanggal |
| R-17 | Heuristik overload "rasio pcs per menit" bertentangan dengan prioritas meminimalkan pcs backlog | diganti DP: subset dengan durasi `>= excess` dan pcs minimum |
| R-18 | Tie-break 12.3, 12.6, dan pilihan Contoh 4 tidak konsisten | satu urutan tie-break final ditetapkan, dipakai di Contoh 4 |
| R-19 | A-06 dan A-12 hanya disebut blocker tanpa usulan konkret | usulan Proposed ditambahkan: satu hari kerja sebelumnya (9.3a), `Unplanned Collect` (14.7a) |
| R-20 | Rekonsiliasi revisi belum memetakan status queue ke tindakan | tabel status queue + 9 langkah + aturan anti-dobel ditambahkan di 14.3 |

### 24.7 Perhitungan sebelum dan sesudah koreksi final

| Kasus | Sebelum | Sesudah |
|---|---|---|
| Contoh 6, `M = 1.300` | alokasi 1.250, backlog 0 | alokasi 1.250, backlog 50 menit / 30 pcs |
| Contoh 4 hari 5, `M = 205` | target 132,5/72,5 tanpa kandidat | kandidat 4 kombinasi, pilih 135/70, selisih 5 |
| Contoh 4 total | backlog 0 tanpa bukti | 1.005 pcs = 655 + 350 menit, 101 kanban, backlog 0 terbukti |
| Overload 50 menit | buang rasio terendah | buang 1 G + 1 F = 30 pcs |

### 24.8 Keputusan yang masih menunggu pengguna (final review)

Blocker:
- A-02 buffer 4 jam: menunggu keputusan pengguna.
- A-06 tanggal produksi: menunggu keputusan; usulan Proposed di 9.3a.
- A-12 scan tanpa queue: menunggu keputusan; usulan Proposed di 14.7a.

Proposed, butuh persetujuan:
- A-03, A-04, A-05, A-07, A-08, A-09, A-10, A-11.

Bukan pertanyaan bisnis:
- A-01 penyelarasan data overtime S1.

---

## 25. Definisi selesai Stage 1 revisi

- [x] Rumus keseimbangan sisa waktu normal dan overtime.
- [x] Pemisahan empat jenis spare.
- [x] Algoritma kanban utuh dan parsial.
- [x] Load leveling dan agregasi multi-part.
- [x] `M` didefinisikan per tanggal produksi.
- [x] Tujuh contoh dihitung ulang dan konsisten secara matematis.
- [x] Contoh 4 diverifikasi sampai total 1.005 pcs.
- [x] Contoh 6 menghasilkan backlog 50 menit, bukan 0.
- [x] Overload memilih backlog pcs minimum.
- [x] Tie-break tunggal dan konsisten.
- [x] Stock buffer ditandai blocker, tanpa formula asumsi.
- [x] Tanggal produksi ditandai blocker + usulan Proposed.
- [x] Scan tanpa queue ditandai blocker + usulan Proposed.
- [x] Rekonsiliasi revisi memetakan status queue.
- [x] Risiko queue ganda Stage 6–7 ditangani desain.
- [x] Relasi Prisma konsisten.
- [x] Review findings ditulis.
- [x] Tidak ada perubahan source, schema, migration, atau data.

Status: **Ready for Approval**. Bukan Approved. Stage 2 dan Stage 4 belum dimulai.
