# Stage 4 Business Decision Pack

Tanggal: 2026-12-12
Status: **BAHAN KEPUTUSAN — BUKAN IMPLEMENTASI**
Sifat: analisis dan dokumentasi. Tidak ada perubahan source, schema, migration,
konfigurasi, atau data.

Dokumen ini melanjutkan `STAGE4-READINESS-AUDIT.md`. Isinya bukan pengulangan
audit, melainkan pilihan keputusan yang perlu ditetapkan pemilik proses sebelum
Stage 4 boleh dipakai untuk perencanaan resmi.

## 1. Cara memakai dokumen ini

1. Baca bagian 2 sampai 8.
2. Tetapkan keputusan pada tabel bagian 9.
3. Untuk keputusan yang membutuhkan data, serahkan data resmi ke Admin.
4. Jangan meminta implementasi sebelum keputusan dan data selesai.
5. Setelah keputusan ditetapkan, perbarui `DECISIONS.md` melalui persetujuan
   pengguna, lalu baru buat rencana perubahan source.

Label status yang dipakai:

- `PENDING`: keputusan bisnis belum ada.
- `PROPOSED`: usulan sudah ada, belum disetujui.
- `ACCEPTED`: sudah disetujui sebelumnya; jangan diulang.
- `MASTER DATA REQUIRED`: perlu nilai resmi dari pemilik proses.
- `CONFIGURATION REQUIRED`: perlu konfigurasi resmi dan tervalidasi.

## 2. Sumber yang diperiksa

Dokumen:

- `STAGE4-READINESS-AUDIT.md` — temuan audit 2026-12-12.
- `STAGE-1-BUSINESS-RULES.md` §3 (kepemilikan data), §4 (validasi Master Data),
  §5 (kapasitas), §6 (stok dan A-02), §7 (konversi waktu dan A-08),
  §8 (kanban), §9 (tanggal dan A-06), §10 (load leveling), §11–§13 (shift,
  spare, alokasi).
- `DECISIONS.md` — Q-02, A-01, A-03, A-04, A-05, A-07, A-09, A-10, A-11
  (Accepted); A-06 dan A-12 (Proposed); A-02 dan A-08 (Pending).
- `STAGE-4-PRODUCTION-PLANNING-ENGINE.md` §3, §6, §10, §13.
- `PROGRESS.md`, `NEXT-STEP.md`.

Source yang diperiksa ulang:

- `backend/src/services/productionPlanning.service.ts`
- `backend/src/lib/kanbanAllocation.ts`
- `backend/src/lib/weeklyPlan.ts`
- `backend/src/lib/productionCalendar.ts`
- `backend/src/routes/weeklyPlan.ts`
- `backend/prisma/schema.prisma`

Database produksi `wpc` hanya dibaca. Tidak ada query tulis.

## 3. A-02 — Buffer 4 jam

### 3.1 Status dan bukti

Status dokumen asli: **PENDING** (`DECISIONS.md` baris 256; Stage 1 §6.2).
Konsolidasi 2026-12-17: user memutuskan **tahap awal no-buffer** (tanpa formula buffer baru; pakai transaksi stok existing). Keputusan ini dicatat di `DECISIONS.md`/`STAGE4-USER-DECISIONS.md`. Gate kode masih `A-02_PENDING`; pelepasan blocker butuh persetujuan owner + perubahan gate/test.

Yang ditemukan:

- Dokumen hanya menyebut istilah "buffer 4 jam". Tidak ada definisi proses,
  satuan, field, atau rumus resmi.
- `StockItem.buffer` bertipe `Int`, berisi pcs, dan selalu 0 pada seed Assy.
  Tidak ada kode yang mengisinya.
- `StockItem.safetyStock` dihitung `max(packaging, ceil(maxStore × 0.15))`.
  Itu batas status stok, bukan durasi 4 jam.
- `StockItem.maxStore` adalah batas kapasitas penyimpanan, bukan buffer.
- `InventoryLocation` hanya punya `capacity` pcs; tidak ada field jam.
- `BufferItem.waitingMinutes` adalah waktu tunggu box, bukan cadangan produksi.
- Schema Stage 4 punya `availableStockPcs`, `safetyStockPcs`, `netRequirementPcs`
  (`schema.prisma:299–301`), tetapi engine tidak pernah menulisnya.
- Engine memakai `customerCollectQty` langsung sebagai demand
  (`productionPlanning.service.ts:316–322`). Stok tidak dikurangi sama sekali.

Kesimpulan: **TIDAK DAPAT DITETAPKAN** tanpa definisi pemilik proses. Jangan
mengisi `buffer`, `safetyStock`, atau `availableStockPcs` dengan asumsi.

### 3.2 Kemungkinan arti buffer 4 jam

Dokumen tidak memilih salah satu. Berikut kemungkinan yang perlu dikonfirmasi:

| Kemungkinan arti | Penjelasan | Field yang cocok | Konsekuensi |
|---|---|---|---|
| Cadangan output 4 jam | Stok aman untuk menutup output produksi selama 4 jam | `buffer` atau field baru | Stok cadangan tidak boleh dipakai untuk memenuhi demand |
| Cadangan demand 4 jam | Stok aman untuk menutup customer collect selama 4 jam | `buffer` atau hasil hitung | Perlu profil demand per jam/hari |
| Batas minimum persediaan | Buffer hanya alarm, bukan pengurang | `safetyStock` | Tidak mengubah kebutuhan produksi |
| Waktu mulai lebih awal | Produksi dimulai 4 jam sebelum kebutuhan | `productionStart`/jam | Bukan stok; mengubah tanggal/jam, bukan pcs |

Jika buffer adalah cadangan fisik, ia mengurangi stok yang boleh dipakai. Jika
buffer hanya batas minimum, ia tidak mengurangi kebutuhan produksi. Dua arti ini
memberi hasil yang berbeda dan tidak boleh dicampur.

### 3.3 Dasar perhitungan buffer

Jika buffer dinyatakan dalam pcs, ada tiga dasar yang mungkin. Tidak ada dokumen
yang memilih salah satunya.

1. **Dari output part**
   ```text
   bufferPcs(part) = ceil(4 jam × 60 menit × 60 detik / cycleTimeEfektifDetik)
   ```
   Data: cycle time efektif per part. Contoh simbolis: `CT = 60 detik/pcs`
   menghasilkan `bufferPcs = 240` pcs. Ini hanya ilustrasi rumus, bukan data
   produksi.

2. **Dari demand customer**
   ```text
   bufferPcs(part) = ceil(demandRatePerJam(part) × 4)
   ```
   Data: demand per jam atau demand harian dan jam kerja. Contoh simbolis:
   demand 100 pcs/hari, 8 jam kerja, buffer = 50 pcs. Ini ilustrasi, bukan data
   resmi.

3. **Dari angka pcs tetap di Master Data**
   ```text
   bufferPcs(part) = StockItem.buffer
   ```
   Data: nilai resmi per part dari pemilik proses. Saat ini semua 0, jadi belum
   bisa dipakai.

Jika buffer dinyatakan dalam menit, tidak perlu konversi pcs. Namun engine
bekerja dengan pcs dan kanban, sehingga konversi tetap diperlukan sebelum
alokasi.

### 3.4 Cakupan buffer

| Cakupan | Dukungan data saat ini | Catatan |
|---|---|---|
| Per Part Number | Kuat: `StockItem` per part | Paling langsung; buffer tiap part dapat berbeda |
| Per line | Lemah: tidak ada stok per line | Perlu agregasi; risiko double count jika part muncul di beberapa konteks |
| Per shift | Tidak ada field stok per shift | Buffer adalah persediaan, bukan kapasitas shift |
| Seluruh proses | Lemah: tidak ada stok proses | Perlu definisi batas proses dan agregasi |

Rekomendasi analisis: jika buffer harus dihitung, cakupan **per Part Number**
paling cocok dengan struktur data yang ada. Ini belum keputusan; pemilik proses
tetap harus menetapkan cakupan resmi.

### 3.5 Hubungan dengan safetyStock, maxStore, dan availableStockPcs

```text
store              = saldo fisik saat ini
safetyStock        = batas minimum status stok
maxStore           = batas kapasitas penyimpanan
buffer4hPcs        = cadangan 4 jam (jika diputuskan sebagai cadangan fisik)
availableStockPcs  = stok yang boleh dipakai untuk memenuhi demand
netRequirementPcs  = kebutuhan produksi setelah stok tersedia
```

`maxStore` tidak boleh dipakai sebagai pengurang. `safetyStock` hanya boleh
dikurangi satu kali. Jika `safetyStock` sudah mencakup buffer 4 jam, mengurangi
`buffer4hPcs` lagi berarti mengurangi dua kali.

### 3.6 Opsi formula yang sudah tercatat di Stage 1

Stage 1 §6.2 sudah mencatat tiga kandidat, belum dipilih:

| Opsi | Rumus | Data | Contoh simbolis | Dampak kebutuhan produksi | Risiko |
|---|---|---|---|---|---|
| A | `available = store − safetyStock` | `store`, `safetyStock` | `store=1.000`, `safetyStock=150` → `available=850` | Buffer tidak mengurangi; kebutuhan bisa lebih rendah dari yang aman | Buffer 4 jam diabaikan |
| B | `available = store − safetyStock − buffer4hPcs` | `store`, `safetyStock`, `buffer4hPcs` | `buffer4hPcs=120` → `available=730` | Kebutuhan naik dibanding A | Double count jika `safetyStock` sudah termasuk buffer |
| C | `available = store − buffer4hPcs` | `store`, `buffer4hPcs` | `available=880` | Kebutuhan di antara A dan B | `safetyStock` tidak terlindungi |

Contoh angka di atas hanya ilustrasi aritmetika, bukan data produksi.

Jika `netRequirementPcs` didefinisikan sebagai selisih demand terhadap stok
tersedia, bentuk umumnya:

```text
netRequirementPcs = max(0, demandPcs − availableStockPcs)
```

Bentuk final belum ditetapkan di Stage 1. Yang pasti: makin kecil
`availableStockPcs`, makin besar `netRequirementPcs` pada demand yang sama.

### 3.7 Buffer sebagai pengurang atau batas minimum

| Perlakuan | Apakah mengurangi kebutuhan produksi? | Dampak |
|---|---|---|
| Buffer sebagai stok yang direservasi | Ya, lewat `availableStockPcs` yang lebih kecil | Kebutuhan produksi naik; stok cadangan tidak boleh dipakai |
| Buffer sebagai batas minimum | Tidak | Hanya warning/status; kebutuhan produksi tidak berubah |
| Buffer sebagai waktu mulai | Tidak langsung | Menggeser tanggal/jam produksi, bukan pcs |

Keputusan ini harus eksplisit. Jika tidak, dua implementasi bisa menghasilkan
angka berbeda untuk demand yang sama.

### 3.8 Informasi yang harus dijawab pemilik proses untuk A-02

1. Buffer 4 jam berarti cadangan output, cadangan demand, batas minimum, atau
   waktu mulai?
2. Satuannya menit atau pcs?
3. Disimpan di field mana: `StockItem.buffer`, `safetyStock`, field baru, atau
   dihitung saat calculate?
4. Apakah `safetyStock` sudah termasuk buffer 4 jam?
5. Dihitung per Part Number, line, shift, atau seluruh proses?
6. Dihitung dari cycle time, demand, atau angka tetap?
7. Apakah buffer mengurangi `netRequirementPcs` atau hanya menjadi warning?

Tanpa tujuh jawaban ini, formula tidak boleh dibuat.

## 4. A-06 — Production date vs customer collect date

### 4.1 Status

- `productionDate = collectDate`: perilaku kode saat ini.
- `productionDate = satu hari kerja sebelum collectDate`: **PROPOSED**, belum
  Accepted (`DECISIONS.md` baris 249; Stage 1 §9.3a).
- Stage 1 §9.3 menyatakan offset belum ditetapkan: 0, 1, 2, 3 hari, kalender
  atau hari kerja, dan apakah produksi pada tanggal collect diizinkan.

Kode (2026-12-17, A-06 accepted Opsi A; trace tetap valid):

```text
backend/src/lib/productionPlanningCore.ts
  // "Note: productionDate = collectDate until A-06 is accepted"
  const collectDate = productionDate // Until A-06 decided
backend/src/lib/weeklyPlan.ts
  collectDatesInPeriod() -> only working collect dates in period
backend/src/services/productionPlanning.service.ts
  persist productionDate = alloc.productionDate
  release uses productionDate ?? collectDate, validates isWorkingDate(productionDate)
  QueueItem.collectDate is written as productionDate; kanban code uses productionDate
backend/src/middleware/stage4Operations.ts
  A-06_PENDING still blocks Stage 4 operations
```

Perilaku aktual: collect date difilter hari kerja; engine set `productionDate == collectDate`; tidak ada offset/hari-kerja-sebelumnya. Non-working day hanya relevan jika masuk alokasi (warning `NON_WORKING_DAY`, kapasitas 0).

### 4.1a Analisis teknis (2026-12-17, read-only)

Perilaku kode saat ini:
- `weeklyPlan.ts` `collectDatesInPeriod()` hanya mengembalikan tanggal collect yang lolos `isWorkingDate()` dalam periode.
- `productionPlanningCore.ts` menghitung per `collectDate` lalu set `productionDate = collectDate` (komentar: "until A-06 is accepted").
- Load leveling (`loadLevelingDays`) bekerja di tanggal yang ada (kunci map), hanya memindah antar hari kerja (`workingDates`).
- Persist menyimpan `productionDate = alloc.productionDate`. Release memakai `productionDate ?? collectDate`, cek `isWorkingDate(productionDate)`, dan membuat QueueItem dengan `collectDate` field = `productionDate` + kanban code tanggal produksi.
- `A-06_PENDING` masih ada di `stage4ReadinessBlockers()` -> operasi Stage 4 tetap terkunci.

Contoh konkret (kalender Mon-Fri, libur 2026-12-26 Jumat; collect Senin 2026-12-29):
- Opsi A (current, offset 0): productionDate = 2026-12-29. Kapasitas dihitung hari Senin itu. Tidak ada slack sebelum collect.
- Opsi B (1 hari kerja sebelum collect): mundur dari 2026-12-29 -> 28 Minggu skip, 27 Sabtu skip, 26 Jumat libur skip, 25 Kamis kerja => productionDate = 2026-12-25 (3 hari kalender mundur, tapi 1 hari kerja). Produksi lebih awal; beban pindah ke 2026-12-25.

Dampak utama Opsi B:
- Butuh fungsi "previous working day" berbasis kalender (hari kerja/libur/override).
- Bisa mendorong productionDate keluar periodStart collect (mis. collect Senin pertama periode -> produksi Jumat minggu sebelumnya) sehingga period/range/load-leveling harus didefinisikan ulang.
- Queue target/kanban date berubah ke hari produksi; perlu keputusan apakah field QueueItem.collectDate tetap makna collect atau ikut production date.
- Release/readiness harus validasi tanggal produksi, bukan hanya tanggal collect.
- Perlu aturan jika previous working day tidak ditemukan dalam horizon kalender.

### 4.2 Perbandingan dua alternatif

| Dimensi | Opsi 0: production = collect | Opsi 1: satu hari kerja sebelumnya |
|---|---|---|
| ProductionCalendar | Tanggal collect harus hari kerja; jika tidak, tidak ada tanggal produksi | Offset mencari hari kerja sebelumnya; lebih tahan terhadap libur |
| Hari libur | Collect pada hari libur tidak bisa diproduksi pada hari itu | Libur digeser mundur sampai hari kerja |
| Minggu/non-working | Collect Minggu tidak punya tanggal produksi | Collect Minggu dipetakan ke Jumat sebelumnya pada kalender Senin–Jumat |
| Perencanaan S1/S2 | Beban tetap pada tanggal collect | Beban pindah ke tanggal lebih awal; bisa masuk minggu sebelumnya |
| Deadline collect | Pas, tanpa slack | Lebih awal dari deadline; slack bertambah |
| Load leveling | Hanya tanggal collect yang jadi kandidat | Kandidat tanggal lebih banyak/berbeda; perlu kalender |
| Backlog dan konservasi demand | Jumlah unit tetap; backlog jika tanggal collect tidak feasible | Jumlah unit tetap; backlog bisa naik jika kapasitas tanggal sebelumnya penuh |

Catatan penting: offset satu hari kerja **bukan** offset tiga hari kalender.
Stage 1 §9.2 hanya memberi contoh produksi 11–17 Desember untuk collect 14–18
Desember. Contoh itu bukan bukti offset tiga hari.

### 4.3 Contoh kalender hipotetis

**Ilustrasi, bukan data produksi resmi.**

Kalender:

- Hari kerja: Senin–Jumat.
- Libur: Rabu 13 Januari 2027.
- Customer collect: Kamis 14 Januari 2027.

Hasil:

| Aturan | Tanggal produksi | Alasan |
|---|---|---|
| Opsi 0 | Kamis 14 Januari 2027 | Sama dengan collect; hari kerja |
| Opsi 1 | Selasa 12 Januari 2027 | Mundur dari Rabu 13 (libur), lalu ke Selasa 12 |

Jika collect Senin 11 Januari 2027:

| Aturan | Tanggal produksi | Alasan |
|---|---|---|
| Opsi 0 | Senin 11 Januari 2027 | Sama dengan collect |
| Opsi 1 | Jumat 8 Januari 2027 | Satu hari kerja sebelumnya; masuk minggu sebelumnya |

Contoh ini menunjukkan dua hal:

1. Offset 1 dapat memindahkan produksi ke luar periode collect.
2. `productionStart`/`productionEnd` harus mencakup tanggal produksi, bukan hanya
   `periodStart`/`periodEnd`.

### 4.4 Konsekuensi jika A-06 belum ditetapkan

- Kode tetap memakai offset 0.
- Tidak ada offset otomatis yang boleh diaktifkan.
- Perencanaan resmi tidak boleh dirilis karena aturan tanggal belum final.
- Jika UI menampilkan tanggal produksi, label harus jelas bahwa itu tanggal
  collect, bukan tanggal produksi final.
- Perubahan A-06 setelah alokasi dibuat akan mengubah tanggal, load leveling,
  kapasitas harian, dan backlog. Semua harus dihitung ulang.

### 4.5 Informasi yang harus dijawab untuk A-06

1. Offset 0, 1, 2, 3 hari, atau lain?
2. Offset dalam hari kalender atau hari kerja?
3. Apakah produksi pada tanggal collect diizinkan?
4. Bagaimana libur menggeser deadline?
5. Satu deadline per periode atau per part?
6. Bagaimana `CollectPlan.deliveryDate` berhubungan dengan `collectDate`?
7. Apakah `productionStart`/`productionEnd` boleh keluar dari periode collect?

## 5. A-08 - Cycle time dan efisiensi 85%

### 5.0 Keputusan initial (2026-12-17)
- **Accepted initial: Opsi A**. Cycle time tersimpan dianggap cycle time efektif untuk perhitungan awal.
- Rumus tetap: `menit = qty * cycleTimeSeconds / 60` (langsung). Tidak ada faktor 0.85. Tidak ada koreksi ganda.
- 5 nilai awal (tetap provisional, editable Admin): 5220AU50=57, 5220BA42=62, 75110B000P=68, 75110C000P=74, 75114W000P=81 detik.
- `A-08_PENDING` dihapus dari readiness gate. `CYCLE_TIMES_PROVISIONAL` **tetap blocker** sampai konfirmasi final nilai.

### 5.1 Dua interpretasi

| Interpretasi | Arti | Rumus waktu produksi | Contoh 1.000 pcs, CT 60 detik |
|---|---|---|---|
| 1. Cycle time ideal | Waktu ideal; efisiensi 85% belum masuk | `menit = qty × CT / 60 / 0,85` | `1.000 × 60 / 60 / 0,85 = 1.176,47` menit |
| 2. Cycle time efektif | Waktu sudah memperhitungkan efisiensi | `menit = qty × CT / 60` | `1.000` menit |

Contoh angka hanya ilustrasi matematis, bukan data part.

Perbedaan beban: interpretasi 1 menghasilkan beban **17,65% lebih tinggi**
(`1 / 0,85 = 1,17647`). Jika kapasitas harian maksimum 1.250 menit:

- Interpretasi 2: beban 1.000 menit, masih di fase overtime.
- Interpretasi 1: beban 1.176,47 menit, masih di bawah 1.250 tetapi overtime
  lebih besar.
- Pada beban 1.100 menit interpretasi 2, interpretasi 1 menjadi 1.294,12 menit
  dan menghasilkan overload sekitar 44 menit.

### 5.2 Dampak terhadap kapasitas dan alokasi

| Aspek | Interpretasi 1 (ideal) | Interpretasi 2 (efektif) |
|---|---|---|
| Durasi per kanban | Naik 17,65% | Tetap |
| Overload | Lebih cepat tercapai | Lebih lambat |
| Backlog | Berpotensi lebih besar | Berpotensi lebih kecil |
| Keseimbangan S1/S2 | Target bergeser karena M berubah | Sesuai perhitungan sekarang |
| Jumlah hari feasible | Bisa berkurang | Lebih banyak |
| Release | Tidak boleh sebelum interpretasi dipastikan | Sama |

Jangan menggabungkan dua cara: menaikkan waktu dengan `/0,85` **dan** menurunkan
kapasitas dengan `×0,85`. Itu menghitung efisiensi dua kali dan membuat beban
efektif sekitar 38% lebih berat dari yang seharusnya.

### 5.3 Asumsi yang dipakai kode saat ini

Kode memakai `ProductionPart.cycleTime` langsung:

```text
productionPlanning.service.ts:312–313  cycleTimeSeconds = part.cycleTime
productionPlanning.service.ts:459–460  cycleTimeSeconds = part.cycleTime
productionPlanning.service.ts:349–350  totalSeconds = Σ durationSeconds
```

Tidak ada `0,85` di jalur kalkulasi. Satu-satunya kemunculan efisiensi adalah
komentar blocker di `routes/weeklyPlan.ts:361`.

Artinya kode saat ini **mengasumsikan interpretasi 2**: cycle time sudah efektif.
Asumsi itu tidak didukung sumber resmi. Jika interpretasi 1 yang benar, engine
saat ini **underestimate** sekitar 15% dari kebutuhan sebenarnya.

### 5.4 Informasi yang harus dijawab untuk A-08

1. Cycle time Master Data adalah waktu ideal atau waktu efektif?
2. Jika ideal, efisiensi 85% dikenakan pada waktu, kapasitas, atau keduanya?
3. Apakah 85% berlaku untuk semua part, model, line, dan shift?
4. Apakah efisiensi berubah per periode atau kondisi?
5. Sumber resmi angka 85% ada di dokumen mana?

Tanpa jawaban ini, jangan menerapkan atau menghapus faktor 0,85.


## 4.2a Analisis teknis A-06 (2026-12-17, read-only)

Perilaku kode saat ini:
- `weeklyPlan.ts collectDatesInPeriod()` mengembalikan hanya collect date yang `isWorkingDate()` dalam periode.
- `productionPlanningCore.ts computePlanAllocations()` mengelompokkan per collect date, lalu set `productionDate = collectDate` (komentar "until A-06 is accepted"). Load leveling hanya antar tanggal existing yang working.
- `productionPlanning.service.ts` persist: `productionDate = alloc.productionDate`. Release: pakai `productionDate ?? collectDate`, validasi `isWorkingDate(productionDate)`, QueueItem `collectDate` ditulis = productionDate, kanban code pakai productionDate.
- `stage4Operations.ts`: `A-06_PENDING` dihapus (2026-12-17, Opsi A accepted). `CYCLE_TIMES_PROVISIONAL` tetap.

| Aspek | Opsi A: production = collect (current) | Opsi B: 1 hari kerja sebelum collect |
|---|---|---|
| Tanggal produksi | Sama dengan collectDate. | Mundur ke hari kerja sebelumnya (skip weekend/libur/override). |
| Kalender/libur | Collect difilter hari kerja. | Offset wajib consult kalender; bisa mundur >1 hari kalender. |
| Weekly Plan period | Period = collect range. | Perlu aturan: productionDate boleh sebelum periodStart? load window/leveling ikut berubah. |
| Load leveling | Antar tanggal collect/produksi yang sama. | Antar tanggal produksi hasil offset; beban bisa pindah ke hari/minggu sebelumnya. |
| Backlog | Muncul saat kapasitas tanggal collect penuh. | Muncul saat kapasitas tanggal produksi-offset penuh; demand total sama. |
| Shift handover / antrean | Queue/kanban target = tanggal produksi (=collect). | Queue/kanban target pindah ke tanggal produksi-offset; perlu makna field collect vs produksi yang eksplisit. |
| Risiko implementasi | Rendah, existing. | Sedang: fungsi previous-working-day, boundary period, leveling keys, release/queue semantics, edge-case tests. |

Contoh konkret (Mon-Fri, libur Jumat 2026-12-26; collect Senin 2026-12-29):
- Opsi A: productionDate 2026-12-29 (Senin), tanpa slack.
- Opsi B: 2026-12-29 mundur 1 hari kerja -> lewati 28 Minggu, 27 Sabtu, 26 libur => productionDate 2026-12-25 (Kamis). Produksi 1 hari kerja lebih awal. Boundary: collect Senin pertama periode bisa menghasilkan productionDate Jumat minggu sebelumnya (di luar periodStart) -> perlu keputusan.

## 5.1a Analisis teknis A-08 (2026-12-17, read-only, 5 nilai awal)

Nilai awal user (Admin-editable, belum final bisnis): 57, 62, 68, 74, 81 detik/pcs. Kode saat ini: `durationSeconds = pcs * cycleTimeSeconds` lalu dibagi 60 (`kanbanAllocation.ts`, `productionPlanningCore.ts`) -> **Opsi A/perilaku efektif langsung**. Tidak ada faktor 0.85.

Kapasitas acuan: S1 480/OT200/max680; S2 420/OT150/max570; total max 1250 menit.

Rumus: `pcs_max = floor(menit_window * 60 / CT_efektif)`. Opsi A: `CT_efektif=CT`. Opsi B (ideal, efisiensi 85%): `CT_efektif = CT/0.85` (durasi +17.65%, pcs -15%).

| CT (s) | CT efektif Opsi B (s) | S1 normal 480m A (pcs) | S1 normal 480m B (pcs) | S1 max 680m A (pcs) | S1 max 680m B (pcs) |
|---:|---:|---:|---:|---:|---:|
| 57 | 67.06 | 505 | 429 | 715 | 607 |
| 62 | 72.94 | 464 | 394 | 658 | 559 |
| 68 | 80.00 | 423 | 360 | 600 | 510 |
| 74 | 87.06 | 389 | 330 | 551 | 468 |
| 81 | 95.29 | 355 | 302 | 503 | 427 |

Contoh konkret (demand 400 pcs, CT 68):
- Opsi A: 453.33 menit -> S1 normal cukup (sisa 26.67 m).
- Opsi B: 533.33 menit -> butuh OT 53.33 m (masih < 680). Untuk demand lebih besar, Opsi B lebih cepat memicu OT/overload/backlog.

Dampak: pilihan A/B mengubah semua menit, fase shift, spare, overload, backlog, dan release plan. Jangan gabung koreksi waktu + koreksi kapasitas sekaligus (double-count).

## 6. Master Data — cycle time Robot G Assy

### 6.1 Temuan aktual (snapshot audit 2026-12-16) + konsolidasi 2026-12-17

| Part Number | Packaging | cycleTime | Status |
|---|---:|---|---|
| 5220AU50 | 39 | 57 (nilai awal 2026-12-17) | active |
| 5220BA42 | 39 | 62 (nilai awal 2026-12-17) | active |
| 75110B000P | 25 | 68 (nilai awal 2026-12-17) | active |
| 75110C000P | 25 | 74 (nilai awal 2026-12-17) | active |
| 75114W000P | 35 | 81 (nilai awal 2026-12-17) | active |

Snapshot audit DB 2026-12-16 menunjukkan nilai ini sudah terisi di produksi. Konsolidasi 2026-12-17: user mengizinkan nilai awal tersebut dan Admin boleh ubah; **belum final konfirmasi bisnis**. `CYCLE_TIMES_PROVISIONAL` tetap di gate sampai konfirmasi final + owner setuju ubah gate/test.

### 6.2 Data yang harus disediakan pemilik proses

Untuk setiap part:

| Data | Keterangan |
|---|---|
| Part Number | Harus cocok dengan `ProductionPart.partNumber` |
| Model yang berlaku | Apakah satu nilai berlaku untuk semua model atau berbeda |
| Nilai cycle time | Angka positif |
| Satuan | Detik per pcs; jika sumber memakai menit per pcs, konversi harus tercatat |
| Sumber nilai | Time study, routing resmi, standar proses, atau dokumen lain |
| Tanggal berlaku | Sejak kapan nilai berlaku |
| Kondisi pengukuran | Line, shift, operator, mesin, metode |
| Pemilik data | Nama/jabatan yang bertanggung jawab |
| Pengesah | Nama/jabatan yang menyetujui |

Jangan memakai `production-capacity.pcsPerHour` sebagai sumber planning; Stage 1
§3 menyatakan field itu tidak dipakai. Jangan menjumlahkan `Routing.cycleTime`
dengan `ProductionPart.cycleTime`; Stage 1 §3 menyatakan tidak dijumlahkan.

### 6.3 Apakah cycle time berbeda per part, model, proses, atau line?

Struktur saat ini:

- `ProductionPart.cycleTime` adalah satu nilai per Part Number.
- `ProductionPart.models` adalah daftar model, bukan nilai cycle time per model.
- `ProductionPart.line` dan `process` adalah atribut part.

Konsekuensi:

- Jika cycle time berbeda per model, schema saat ini tidak punya tempat per
  model. Perlu keputusan apakah nilai per part cukup atau perlu perubahan schema.
- Jika cycle time berbeda per shift atau operator, nilai tunggal per part tidak
  cukup untuk perencanaan detail.
- Jika cycle time berbeda per proses, `ProductionPart.cycleTime` harus
  didefinisikan sebagai waktu proses mana.

Pemilik proses harus menyatakan apakah satu nilai per Part Number cukup. Jangan
mengasumsikan semua model identik.

### 6.4 Kewenangan

- A-07 Accepted: hanya Admin yang boleh mengubah cycle time di Master Data;
  validasi di backend.
- A-07 mengatur izin sistem, bukan kepemilikan angka. Pemilik proses tetap harus
  menetapkan nilai dan pengesahnya.
- Perubahan nilai harus tercatat di audit: siapa, kapan, nilai lama, nilai baru,
  sumber, dan alasan.

### 6.5 Cara validasi agar tidak keliru

1. Nilai harus angka positif dan finite; nol, negatif, teks, dan kosong ditolak.
2. Satuan harus detik per pcs; konversi dari menit per pcs harus eksplisit.
3. Nilai harus punya sumber resmi, bukan perkiraan atau nilai part lain.
4. Bandingkan dengan hasil pengukuran aktual pada kondisi yang sama.
5. Uji ulang setelah perubahan proses, mesin, metode, atau layout.
6. Simpan snapshot nilai pada plan yang sudah dihitung.
7. Jangan mengisi nilai default saat data hilang.
8. Jangan memakai nilai global `pcsPerHour` untuk semua part.

## 7. ShiftConfig

### 7.1 Data aktual vs Q-02

| Parameter | Q-02 Accepted | Data `wpc` | Status |
|---|---:|---:|---|
| S1 normal | 480 menit | 480 menit (engine) | Sesuai |
| S1 overtime max | 200 menit | **9 menit** | Tidak sesuai |
| S1 total max | 680 menit | 489 menit jika membaca DB | Tidak sesuai |
| S2 normal | 420 menit | 420 menit (engine) | Sesuai |
| S2 overtime max | 150 menit | 150 menit | Sesuai |
| S2 total max | 570 menit | 570 menit | Sesuai |

Catatan: engine saat ini tidak membaca `ShiftConfig`; angka 480/200/680 dan
420/150/570 di-hard-code. Data DB S1 = 9 belum memengaruhi kalkulasi, tetapi
tetap salah sebagai konfigurasi resmi.

### 7.2 Konsekuensi jika engine membaca DB saat ini

- Kapasitas S1 maksimum menjadi 489 menit, bukan 680.
- Total kapasitas harian menjadi 1.059 menit, bukan 1.250.
- Beban 1.060–1.250 menit akan dianggap overload padahal masih sanggup.
- Overtime S1 habis setelah 9 menit; sisa beban dipaksa ke S2 atau backlog.
- Keseimbangan S1/S2 dan spare capacity menjadi salah.
- Backlog dan warning overload meningkat tanpa alasan produksi nyata.

### 7.3 Konsekuensi jika engine memakai konstanta hard-code

- Hasil saat ini cocok dengan Q-02.
- Perubahan `ShiftConfig` tidak memengaruhi kalkulasi.
- Status shift aktif di DB tidak dibaca; `getActiveShift()` selalu dua shift
  aktif (`productionPlanning.service.ts:247`).
- Tidak ada bukti konfigurasi mana yang dipakai saat audit atau release.
- Source of truth ganda: DB dan kode bisa berbeda tanpa terdeteksi.
- Stage 1 §3 menyatakan `ShiftConfig` adalah sumber resmi kapasitas shift.

### 7.4 Rekomendasi desain sumber konfigurasi tunggal

Rekomendasi analisis, belum keputusan:

1. `ShiftConfig` menjadi satu-satunya sumber kapasitas shift.
2. Engine membaca normal, overtime, dan status aktif dari `ShiftConfig`.
3. Konstanta resmi hanya dipakai untuk validasi, bukan untuk menghitung.
4. Plan menyimpan snapshot kapasitas per tanggal/shift agar hasil bisa diaudit.
5. Jika `ShiftConfig` tidak valid atau tidak lengkap, calculate/persist/release
   gagal dengan pesan jelas; jangan diam-diam memakai default.
6. Perbaiki S1 overtime dari 9 menjadi 200 melalui perubahan data terkontrol,
   dengan audit dan persetujuan. Jangan seed ulang.

### 7.5 Validasi sebelum konfigurasi dipakai operasional

- Nama shift unik dan dikenali: Shift 1, Shift 2.
- `active` boolean dan minimal satu shift aktif.
- Normal, overtime, dan total maksimum bilangan bulat menit, tidak negatif.
- `normal + overtime = max` untuk setiap shift.
- Total maksimum sesuai Q-02: S1 680, S2 570.
- Jam kerja dan istirahat konsisten dengan kapasitas normal.
- Perubahan konfigurasi tercatat di audit.
- Snapshot kapasitas disimpan pada plan.
- Perubahan konfigurasi setelah plan dihitung memaksa recalculate sebelum
  release.

## 8. ProductionCalendar

### 8.1 Kondisi aktual

- Tidak ada tabel `ProductionCalendar`; kalender disimpan di AppSetting dengan
  key `production-calendar` (`productionCalendar.ts:16`, `:41–44`).
- Key `production-calendar` tidak ada di `wpc`. Keys yang ada: `backup`,
  `notifications`, `preferences`, `printing`.
- Default: `workdays: [1,2,3,4,5,6]`, `holidays: []`
  (`productionCalendar.ts:10–13`).
- Engine kalkulasi tidak memanggil `loadProductionCalendar`; ia meng-hard-code
  nilai default (`productionPlanning.service.ts:338–342`).
- Stage 1 §9.1 mewajibkan tanggal lolos production calendar dan hari libur tidak
  boleh dipakai.

### 8.2 Data kalender minimum

| Data | Contoh format | Keterangan |
|---|---|---|
| Hari kerja | `[1,2,3,4,5]` | ISO: 1 = Senin, 7 = Minggu |
| Hari libur | `["2027-01-01", "2027-01-13"]` | Tanggal `YYYY-MM-DD` |
| Periode berlaku | `2027-01-01` sampai `2027-12-31` | Mencegah kalender kedaluwarsa |
| Versi/effective date | `2027-v1` | Untuk audit dan snapshot |
| Zona waktu | `Asia/Jakarta` | Mencegah geser tanggal |
| Kebijakan Sabtu | 5 hari, 6 hari, atau tanggal spesifik | Sesuai Stage 1 §9.1 |

### 8.3 Cara menentukan hari kerja dan libur

- Hari kerja ditetapkan pemilik proses/plant, bukan engine.
- Hari libur mencakup libur nasional, libur plant, shutdown, dan maintenance.
- Sabtu hanya dipakai bila dipilih dan kalender menyatakan Sabtu kerja.
- Minggu default non-working kecuali diputuskan lain.
- Setiap perubahan kalender harus disetujui dan diaudit.
- Kalender harus mencakup seluruh periode collect dan periode produksi.
- Jika offset A-06 dapat masuk minggu sebelumnya, kalender harus mencakup periode
  itu juga.

### 8.4 Perilaku jika kalender tidak tersedia

| Konteks | Perilaku yang disarankan | Alasan |
|---|---|---|
| Draft/preview | Boleh jalan dengan warning `CALENDAR_MISSING`, hasil berlabel tidak resmi | Agar Admin bisa menyiapkan draft |
| Calculate resmi | Gagal atau minta konfirmasi eksplisit yang tercatat | Fallback tidak boleh dianggap kalender resmi |
| Persist | Gagal jika kalender tidak ada/tidak valid | Data rencana tidak boleh tampak final |
| Release | Gagal | Release harus memakai kalender resmi dan snapshot |

Fallback Senin–Sabtu tanpa libur saat ini **tidak boleh** dipakai untuk
perencanaan resmi. Fallback hanya boleh menjadi tampilan sementara dengan label
jelas.

### 8.5 Risiko memakai fallback untuk perencanaan resmi

- Produksi dijadwalkan pada hari libur atau Minggu.
- Kapasitas mingguan terlalu tinggi karena hari libur dihitung bekerja.
- Deadline collect terlewat karena tanggal produksi tidak valid.
- Overload/backlog salah; keputusan shift salah.
- Plan terlihat siap padahal kalender belum ada.
- Audit tidak bisa membuktikan kalender mana yang dipakai.

### 8.6 Validasi kalender sebelum calculate, persist, dan release

Sebelum calculate:

- Key `production-calendar` ada dan bisa diparse.
- `workdays` tidak kosong dan berisi 1–7.
- `holidays` valid `YYYY-MM-DD`.
- Kalender mencakup seluruh tanggal collect dan tanggal produksi yang mungkin.
- Tanggal collect yang tidak bekerja ditolak atau diberi warning sesuai A-11.

Sebelum persist:

- Semua tanggal produksi valid menurut kalender.
- Snapshot kalender disimpan atau direferensikan.
- Tidak ada hari non-working yang mendapat kapasitas.

Sebelum release:

- Kalender yang dipakai sama dengan snapshot plan.
- Jika kalender berubah, plan harus dihitung ulang dan disetujui ulang.
- Tidak ada backlog yang hilang.

## 9. Interaksi antarkeputusan

### 9.1 Rantai dependensi

```text
A-08 (interpretasi efisiensi)
  + cycle time Master Data
  -> menit efektif per pcs/kanban

A-02 (buffer dan available stock)
  -> netRequirementPcs
  -> jumlah kanban utuh/parsial

ProductionCalendar
  -> tanggal kerja yang feasible

A-06 (offset tanggal)
  -> productionDate per collect
  -> deadline dan periode produksi

ShiftConfig (kapasitas dan shift aktif)
  -> kapasitas per tanggal/shift

Semua di atas
  -> M(date)
  -> alokasi S1/S2
  -> overload dan backlog
  -> approval
  -> release
```

### 9.2 Penjelasan keterkaitan

- **Cycle time** menentukan durasi setiap kanban.
- **A-08** menentukan apakah durasi dikali `1/0,85` atau tidak.
- **A-02** menentukan berapa pcs yang benar-benar perlu diproduksi.
- **ProductionCalendar** menentukan tanggal mana yang boleh dipakai.
- **A-06** menentukan tanggal produksi relatif terhadap collect.
- **ShiftConfig** menentukan batas menit S1/S2 pada tanggal itu.
- **Overload/backlog** adalah hasil akhir dari semua input di atas.

Jika salah satu berubah setelah alokasi dibuat, hasil alokasi tidak lagi valid.

### 9.3 Urutan dependensi yang benar

1. **A-08** — tentukan interpretasi cycle time. Ini mengubah semua nilai menit.
2. **Cycle time Master Data** — isi nilai resmi sesuai interpretasi A-08.
3. **A-02** — tentukan buffer dan `availableStockPcs`; ini mengubah jumlah pcs
   dan kanban. Boleh berjalan paralel dengan A-08, tetapi harus selesai sebelum
   alokasi.
4. **ProductionCalendar** — sediakan kalender resmi. A-06 bergantung padanya.
5. **A-06** — tentukan offset dan `productionDate`.
6. **ShiftConfig** — perbaiki data dan tetapkan sumber konfigurasi tunggal.
7. **Source wiring** — sambungkan engine ke kalender, shift, buffer, dan A-06.
8. **Verifikasi** — unit, integration, persistence, approval, release.
9. **Migration produksi** — setelah keputusan, data, konfigurasi, dan verifikasi.

Alasan urutan:

- A-08 lebih dulu karena mengubah semua perhitungan menit. Jika diubah terakhir,
  semua alokasi dan test harus diulang.
- A-02 sebelum alokasi karena mengubah jumlah pcs/kanban.
- Kalender sebelum A-06 karena offset membutuhkan definisi hari kerja/libur.
- ShiftConfig sebelum alokasi karena menentukan kapasitas.
- Approval/release paling akhir karena bergantung pada hasil yang sudah valid.

## 10. Tabel keputusan untuk user

| ID | Topik | Keputusan yang diperlukan | Opsi | Rekomendasi analisis | Dampak jika belum diputuskan |
|---|---|---|---|---|---|
| A-02 | Buffer 4 jam | Arti, satuan, field, cakupan, dan apakah mengurangi kebutuhan | Cadangan output; cadangan demand; batas minimum; waktu mulai; formula A/B/C Stage 1 | Belum ada dasar untuk memilih. Jika harus dihitung, cakupan per Part Number paling cocok dengan data saat ini, tetapi formula tetap menunggu definisi owner | Engine tidak mengurangi stok; `netRequirementPcs` tidak dapat dihitung benar |
| A-06 | Tanggal produksi | Offset dan dasar hari | 0 hari; 1 hari kerja sebelumnya (Proposed); offset lain | Usulan 1 hari kerja konsisten dengan contoh Stage 1, tetapi masih Proposed. Jangan aktifkan sebelum Accepted | `productionDate = collectDate`; aturan tanggal belum final |
| A-08 | Efisiensi 85% | Apakah cycle time ideal atau efektif | Ideal (bagi 0,85); efektif (tanpa 0,85) | Tidak dapat direkomendasikan tanpa sumber resmi. Kode saat ini mengasumsikan efektif | Semua menit, overload, dan backlog berisiko salah |
| MD-01 | Cycle time 5 part | Nilai resmi per part | Nilai dari time study/routing resmi | Perlu data owner; jangan isi perkiraan | Semua part `MASTER_DATA_MISSING`; calculate tidak bermakna |
| CFG-01 | ProductionCalendar | Hari kerja, libur, periode, versi | 5 hari; 6 hari; tanggal spesifik | Perlu kalender resmi. Untuk calculate/persist/release, fail closed jika tidak ada | Fallback Senin–Sabtu tanpa libur; risiko jadwal libur |
| CFG-02 | ShiftConfig | Sumber tunggal dan koreksi S1 | Baca DB; hard-code; hybrid | Rekomendasi: `ShiftConfig` sumber tunggal, S1 diperbaiki ke 200 secara terkontrol | Data S1 = 9 atau hard-code tidak auditable |
| A-01 | Overtime S1 | Nilai resmi sudah Accepted 200 | — | Tidak perlu diputuskan ulang; yang tersisa pekerjaan data | Data DB tetap 9; engine hard-code 200 |
| A-03/A-04/A-05/A-07/A-09/A-10/A-11 | Shift, kanban, overload, permission, revisi, cakupan, periode | Sudah Accepted | — | Jangan diulang | — |
| WF-01 | Overload approval | Kebijakan sudah Accepted (A-05); implementasi belum | — | Tidak perlu keputusan bisnis baru; perlu desain Stage 6 | Tidak ada endpoint/kolom approval |
| WF-02 | Production release | Kebijakan rilis belum diimplementasikan | — | Stage 6 belum mulai; jangan release | Tidak ada endpoint release; `releasedAt` tidak dipakai |

Catatan: tabel ini tidak membuka kembali keputusan Accepted. A-03, A-04, A-05,
A-07, A-09, A-10, dan A-11 tetap berlaku. A-01 nilainya sudah Accepted; yang
belum adalah penyelarasan data.

## 11. Roadmap penyelesaian

### 11.1 Keputusan bisnis yang harus ditetapkan

1. A-08: ideal vs efektif.
2. A-02: arti buffer, satuan, field, cakupan, dan perlakuan terhadap kebutuhan.
3. CFG-01: kalender resmi (bisa bersamaan dengan A-06).
4. A-06: offset tanggal dan dasar hari.

### 11.2 Master Data yang harus dilengkapi

1. Cycle time resmi untuk 5220AU50, 5220BA42, 75110B000P, 75110C000P,
   75114W000P.
2. Sumber, satuan, tanggal berlaku, dan pengesah untuk setiap nilai.
3. Konfirmasi apakah satu nilai per Part Number cukup untuk semua model.

### 11.3 Konfigurasi yang harus disiapkan

1. AppSetting `production-calendar` resmi.
2. Koreksi `ShiftConfig` S1 overtime 9 → 200 secara terkontrol.
3. Validasi dan snapshot kapasitas shift.
4. Validasi kalender sebelum calculate/persist/release.

### 11.4 Perubahan source yang nantinya mungkin diperlukan

Belum dikerjakan pada ronde ini:

1. Engine membaca `loadProductionCalendar`, bukan hard-code.
2. Engine membaca `ShiftConfig`, bukan konstanta.
3. Perhitungan `availableStockPcs`, `safetyStockPcs`, `netRequirementPcs`.
4. Penerapan A-06 pada `productionDate`.
5. `operationalReady` memeriksa semua blocker, bukan hanya master data.
6. Endpoint/kolom approval dan release.

### 11.5 Verifikasi sebelum produksi

1. Unit test golden dengan cycle time dan A-08 yang sudah ditetapkan.
2. Test kalender: libur, Minggu, Sabtu, offset A-06.
3. Test shift nonaktif dan kapasitas dari `ShiftConfig`.
4. Test buffer dan net requirement.
5. Test persistence dan anti-duplikat.
6. Test approval dan release.
7. Migration dry-run di database uji.
8. Audit read-only produksi sebelum/sesudah.

Jangan menjalankan langkah ini sekarang.

## 12. Verdik Stage 4

| Kapabilitas | Kesiapan teknis | Kesiapan data | Persetujuan bisnis | Verdik operasional |
|---|---|---|---|---|
| Draft calculation | **CONDITIONAL** — mesin berjalan, tetapi kalender/shift/buffer belum tersambung | **NO-GO** — 5 cycle time NULL | **NO-GO** — A-02/A-06/A-08 belum final | **NO-GO** untuk rencana resmi |
| Allocation persistence | **CONDITIONAL** — terbukti di `wpc_test_20261212`, migration produksi belum | **NO-GO** — input belum valid | **NO-GO** — asumsi belum disetujui | **NO-GO** untuk produksi |
| Overload approval | **NO-GO** — endpoint/kolom belum ada | **NO-GO** — overload belum valid | **ACCEPTED policy A-05**, implementasi belum | **NO-GO** |
| Production release | **NO-GO** — endpoint/logika belum ada | **NO-GO** — belum ada rencana valid | **NO-GO** — Stage 6 belum mulai | **NO-GO** |
| Stage 4 production migration | **CONDITIONAL GO** — aditif dan nullable | **N/A** — migration tidak mengisi data | **NO-GO** — keputusan belum final | **CONDITIONAL** setelah persetujuan eksplisit; bukan GO bisnis |

Stage 4 **tidak siap produksi**. Test lulus membuktikan rumus berjalan, bukan
membuktikan data, kalender, shift, buffer, dan keputusan bisnis sudah benar.

## 13. Konfirmasi nol perubahan

Ronde ini hanya membuat dan memperbarui dokumen. Tidak ada:

- perubahan source, schema, atau migration;
- menjalankan migration;
- menulis atau mengubah data database;
- perubahan `.env`, `DATABASE_URL`, Master Data, ShiftConfig, ProductionCalendar,
  atau AppSetting;
- penghapusan `wpc_test_20261212`;
- test yang menulis ke database;
- pekerjaan Stage 5/6;
- commit atau push.

Semua akses database produksi bersifat read-only.
