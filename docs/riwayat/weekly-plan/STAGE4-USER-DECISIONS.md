# Stage 4 — Lembar Keputusan User

Tanggal dibuat: 2026-12-12
Untuk: Pemilik proses Welding Production Planning
Status dokumen: **BELUM DISETUJUI**

Dokumen ini adalah lembar keputusan, bukan laporan teknis. Isinya menjelaskan
pilihan yang perlu diputuskan sebelum perencanaan produksi Stage 4 dipakai untuk
rencana resmi.

Cara mengisi:

1. Baca kondisi dan pilihan pada setiap topik.
2. Pilih satu opsi atau tulis "perlu pembahasan".
3. Isi kolom keputusan dan tanggal.
4. Untuk Master Data dan kalender, isi data resmi. Jangan mengisi perkiraan.
5. Setelah diisi, dokumen ini menjadi dasar pembaruan `DECISIONS.md`.

Status yang dipakai:

- `BELUM DIJAWAB`: belum ada keputusan.
- `SUDAH DIJAWAB`: sudah ada keputusan.
- `PERLU DATA`: menunggu data resmi.
- `PERLU PEMBAHASAN`: perlu dibahas dengan tim proses.

Dokumen ini belum disetujui hanya karena sudah dibuat.

## Ringkasan status awal

| Item | Topik | Status awal |
|---|---|---|
| A-08 | Definisi cycle time dan efisiensi 85% | `BELUM DIJAWAB` |
| A-02 | Buffer 4 jam | `BELUM DIJAWAB` |
| A-06 | Tanggal produksi vs tanggal collect | `BELUM DIJAWAB` (usulan masih Proposed) |
| MD-01 | Cycle time 5220AU50 | `PERLU DATA` |
| MD-02 | Cycle time 5220BA42 | `PERLU DATA` |
| MD-03 | Cycle time 75110B000P | `PERLU DATA` |
| MD-04 | Cycle time 75110C000P | `PERLU DATA` |
| MD-05 | Cycle time 75114W000P | `PERLU DATA` |
| CFG-01 | ShiftConfig S1 overtime | `PERLU DATA` |
| CFG-02 | ProductionCalendar resmi | `PERLU DATA` |
| PQ-01 | Definisi plannedQtyPcs | `BELUM DIJAWAB` |
| PQ-02 | Baris line tanpa unit | `BELUM DIJAWAB` |

---

## BAGIAN 1 — KEPUTUSAN BISNIS

### A-08 — Cycle Time dan Efisiensi 85%

**Status: `BELUM DIJAWAB`**

#### Kondisi saat ini

Master Data punya nilai cycle time per part, tetapi belum ada keputusan resmi
apakah nilai itu waktu ideal atau waktu efektif. Sistem saat ini memakai nilai
cycle time apa adanya, tanpa menambahkan faktor 85%. Perilakunya setara dengan
menganggap cycle time sudah efektif. Asumsi itu belum disetujui.

#### Mengapa keputusan diperlukan

Cycle time menentukan berapa menit waktu produksi untuk setiap pcs dan setiap
kanban. Jika definisinya salah, kapasitas, overtime, overload, dan backlog juga
salah. Keputusan ini harus ditetapkan sebelum nilai cycle time diisi.

#### Pilihan

**Pilihan 1 — Cycle time adalah waktu ideal, efisiensi 85% belum masuk**

Rumus:

```text
menit produksi = qty × cycle time / 60 / 0,85
```

Artinya waktu produksi harus dikoreksi dengan efisiensi 85%.

**Pilihan 2 — Cycle time adalah waktu efektif, efisiensi 85% sudah masuk**

Rumus:

```text
menit produksi = qty × cycle time / 60
```

Artinya nilai Master Data dipakai langsung tanpa koreksi tambahan.

#### Perbedaan hasil

Contoh ilustrasi: 1.000 pcs dengan cycle time 60 detik/pcs.

| Pilihan | Menit produksi |
|---|---:|
| 1. Waktu ideal, dikoreksi 85% | 1.176,47 menit |
| 2. Waktu efektif, tanpa koreksi | 1.000 menit |

Selisihnya 17,65% lebih tinggi pada Pilihan 1. Contoh ini hanya ilustrasi
matematis, bukan data part.

#### Konsekuensi

| Pilihan | Konsekuensi |
|---|---|
| 1. Ideal, dikoreksi 85% | Beban naik; overload dan backlog lebih cepat muncul; kapasitas terasa lebih ketat |
| 2. Efektif, tanpa koreksi | Beban lebih rendah; risiko underestimate jika cycle time sebenarnya masih ideal |
| Salah menerapkan keduanya | Efisiensi dihitung dua kali; beban menjadi jauh lebih berat dari seharusnya |

Jangan menerapkan faktor 85% pada waktu **dan** menurunkan kapasitas menjadi 85%
sekaligus.

#### Keputusan user

```text
[ ] Pilihan 1 — cycle time ideal, perlu faktor efisiensi 85% (dibagi 0,85)
[ ] Pilihan 2 — cycle time efektif, tanpa faktor 85%
[ ] Perlu pembahasan

Catatan user:
______________________________________________________________________

Nama: ______________________________  Tanggal: ____________________
```

---

### A-02 — Buffer 4 Jam

**Status: `BELUM DIJAWAB`**

#### Kondisi saat ini

Dokumen menyebut "buffer 4 jam", tetapi belum ada definisi resmi:

- buffer berarti cadangan stok, batas minimum, atau waktu mulai lebih awal;
- satuannya menit atau pcs;
- disimpan di kolom data mana;
- berlaku per part, per line, per shift, atau seluruh proses;
- apakah buffer mengurangi kebutuhan produksi atau hanya menjadi peringatan.

Data yang ada:

- `StockItem.buffer` berisi angka pcs dan saat ini 0.
- `StockItem.safetyStock` dihitung `max(packaging, ceil(maxStore × 0,15))`, bukan
  buffer 4 jam.
- Belum ada kolom data untuk durasi 4 jam.
- Sistem saat ini belum mengurangi stok dalam perhitungan produksi.

#### Mengapa keputusan diperlukan

Buffer menentukan berapa stok yang boleh dipakai untuk memenuhi customer collect.
Jika buffer dianggap stok yang tidak boleh dipakai, kebutuhan produksi naik. Jika
buffer hanya batas minimum, kebutuhan produksi tidak berubah.

#### Pilihan formula

Opsi berikut disalin dari Business Decision Pack. Tidak ada opsi baru.

**Opsi A**

```text
available = store − safetyStock
```

**Opsi B**

```text
available = store − safetyStock − buffer4hPcs
```

**Opsi C**

```text
available = store − buffer4hPcs
```

Keterangan:

- `available` = stok yang boleh dipakai untuk memenuhi demand.
- `store` = stok fisik saat ini.
- `safetyStock` = batas minimum stok.
- `buffer4hPcs` = jumlah pcs cadangan 4 jam.

#### Data yang dibutuhkan

Sebelum memilih, pemilik proses harus menetapkan:

1. `buffer4hPcs` dihitung dari apa, atau apakah nilainya diisi langsung.
2. Apakah `safetyStock` sudah mencakup buffer 4 jam.
3. Buffer berlaku per part, per line, per shift, atau seluruh proses.
4. Buffer disimpan di kolom data mana.
5. Apakah buffer mengurangi kebutuhan produksi atau hanya menjadi batas minimum.

Jika `buffer4hPcs` belum ada, Opsi B dan C belum bisa dipakai.

#### Dampak terhadap kebutuhan produksi

Bentuk umum (bukan rumus final; Stage 1 belum menetapkan formula final):

```text
kebutuhan produksi = max(0, demand customer − available)
```

Bentuk ini hanya menunjukkan arah dampak. Jika buffer mengurangi `available`,
kebutuhan produksi naik. Jika buffer hanya batas minimum, kebutuhan produksi
tidak berubah.

Contoh simbolis, bukan data produksi:

| Opsi | Store | SafetyStock | Buffer4hPcs | Available | Dampak |
|---|---:|---:|---:|---:|---|
| A | 1.000 | 150 | — | 850 | Buffer tidak mengurangi |
| B | 1.000 | 150 | 120 | 730 | Kebutuhan produksi naik |
| C | 1.000 | — | 120 | 880 | Safety stock tidak terlindungi |

#### Konsekuensi

| Opsi | Konsekuensi |
|---|---|
| A | Paling sederhana; buffer 4 jam tidak dipakai; risiko kekurangan stok jika buffer wajib |
| B | Melindungi safety stock dan buffer; risiko double count jika safetyStock sudah termasuk buffer |
| C | Melindungi buffer; risiko stok turun di bawah safety stock |

#### Keputusan user

```text
[x] Tahap awal: tidak pakai buffer 4 jam / no-buffer. Jangan tambah formula buffer.
[ ] Opsi A — available = store − safetyStock
[ ] Opsi B — available = store − safetyStock − buffer4hPcs
[ ] Opsi C — available = store − buffer4hPcs
[ ] Perlu pembahasan

Catatan user:
2026-12-17: tahap awal jangan pakai buffer. Pakai mekanisme transaksi stok existing.

Nama: user  Tanggal: 2026-12-17
```

---

### A-06 — Tanggal Produksi vs Tanggal Customer Collect

**Status: `BELUM DIJAWAB` — usulan satu hari kerja sebelumnya masih `PROPOSED`**

#### Kondisi saat ini

Sistem menetapkan tanggal produksi sama dengan tanggal customer collect:

```text
production date = collect date
```

Usulan "satu hari kerja sebelum customer collect" sudah ada, tetapi belum
disetujui. Usulan itu bukan keputusan final.

#### Mengapa keputusan diperlukan

Tanggal produksi menentukan:

- hari kerja yang boleh dipakai;
- kapasitas S1 dan S2 pada hari itu;
- deadline customer collect;
- pembagian beban antarhari;
- kapan backlog muncul.

#### Pilihan

**Pilihan 1 — Tanggal produksi sama dengan tanggal collect (offset 0)**

Produksi dilakukan pada tanggal collect.

**Pilihan 2 — Satu hari kerja sebelum tanggal collect (Proposed)**

Produksi dilakukan pada hari kerja sebelumnya. Jika hari sebelumnya libur atau
bukan hari kerja, tanggal digeser ke hari kerja sebelumnya sampai ditemukan hari
kerja.

Contoh ilustrasi. Hasil di bawah ini bergantung pada ProductionCalendar resmi
yang belum disetujui. Sabtu **tidak otomatis libur**: jika kalender menyatakan
Sabtu hari kerja, maka Collect Senin dapat diproduksi hari Sabtu.

| Situasi | Offset 0 | Satu hari kerja sebelumnya |
|---|---|---|
| Collect Senin | Produksi Senin | Mulai dari Minggu, mundur sampai hari kerja pertama menurut kalender (Jumat bila Sabtu dan Minggu libur; Sabtu bila Sabtu kerja) |
| Collect setelah hari libur | Produksi pada tanggal collect | Produksi pada hari kerja sebelum hari libur |
| Collect pada hari non-working | Tanggal collect harus hari kerja; jika tidak, ditolak atau diberi warning sesuai A-11 | Dicari hari kerja sebelumnya |

#### Dampak

| Aspek | Offset 0 | Satu hari kerja sebelumnya |
|---|---|---|
| ProductionCalendar | Tanggal collect harus hari kerja | Offset memakai kalender untuk mencari hari kerja |
| Hari libur | Collect pada hari libur tidak bisa diproduksi | Libur digeser ke hari kerja sebelumnya |
| Deadline customer | Produksi tepat pada tanggal collect | Produksi lebih awal; slack bertambah |
| Load leveling | Hanya tanggal collect yang jadi kandidat | Kandidat tanggal bisa masuk minggu sebelumnya |
| S1/S2 | Beban pada tanggal collect | Beban pindah ke tanggal lebih awal |
| Backlog | Backlog jika tanggal collect tidak feasible | Backlog bisa naik jika kapasitas tanggal sebelumnya penuh |
| Demand | Jumlah pcs tetap | Jumlah pcs tetap; hanya tanggal berubah |

#### Konsekuensi jika belum diputuskan

- Sistem tetap memakai offset 0.
- Offset satu hari kerja tidak boleh diaktifkan otomatis.
- Rencana belum boleh dirilis sebagai rencana resmi.
- Jika keputusan berubah setelah alokasi dibuat, alokasi harus dihitung ulang.

#### Keputusan user

```text
[ ] Pilihan 1 — production date = collect date (offset 0)
[ ] Pilihan 2 — satu hari kerja sebelumnya (Proposed)
[ ] Perlu pembahasan

Catatan user:
______________________________________________________________________

Nama: ______________________________  Tanggal: ____________________
```

---

### PQ-01 — Definisi `plannedQtyPcs`

**Status: `BELUM DIJAWAB`**

#### Kondisi saat ini

`plannedQtyPcs` adalah kolom pada `WeeklyProductionPlanDay` (satu baris per
line per tanggal produksi). Kode saat ini mengisi kolom itu dengan total demand
mingguan (`WeeklyProductionPlanLine.customerCollectQty`), sehingga total
mingguan terulang di setiap baris tanggal. Pada periode 6 hari kerja, demand
tercatat 6 kali di database. Analisis lengkap:
[STAGE4-PLANNED-QTY-SEMANTICS.md](./STAGE4-PLANNED-QTY-SEMANTICS.md).

#### Mengapa keputusan diperlukan

`plannedQtyPcs` dipersist ke database, dikembalikan oleh API
`POST /weekly-plans/:id/calculate`, dan akan jadi dasar agregasi serta release.
Jika definisinya salah, jumlah planned antar hari tidak sama dengan demand dan
demand dihitung berulang.

#### Pilihan

**Opsi A — Total demand mingguan** (perilaku kode saat ini)

Setiap baris tanggal menyimpan total mingguan line.

**Opsi B — Demand harian sebelum alokasi**

Setiap baris tanggal menyimpan demand harian hasil distribusi
(`splitEvenly`), sebelum alokasi shift. Nilainya sama dengan
`WeeklyProductionPlanDay.customerCollectQty` yang sudah ada.

**Opsi C — Pcs yang benar-benar teralokasi pada hari tersebut** (rekomendasi)

`plannedQtyPcs` = pcs line yang dialokasikan ke S1 + S2 pada tanggal itu.
`backlogPcs` menyimpan sisa yang belum teralokasi. Sehingga:

```text
plannedQtyPcs + backlogPcs = unit harian line pada tanggal itu
```

#### Contoh validasi: demand 600 pcs, 6 hari kerja

Demand harian hasil distribusi: 100 pcs per hari.

Jika seluruh demand teralokasi (tidak ada overload), dengan Opsi C:

| Tanggal | plannedQtyPcs | backlogPcs | planned + backlog |
|---|---:|---:|---:|
| Hari 1..6 (masing-masing) | 100 | 0 | 100 |
| **Total seluruh hari** | **600** | 0 | **600 = demand** |

Jika satu hari overload (contoh: hanya 80 pcs muat), dengan Opsi C:

| Tanggal | plannedQtyPcs | backlogPcs | planned + backlog |
|---|---:|---:|---:|
| Hari overload | 80 | 20 | 100 |
| Hari lain (5 hari) | 100 | 0 | 100 |
| **Total seluruh hari** | **580** | **20** | **600 = demand** |

Invarian yang harus berlaku pada Opsi C:

1. Total `plannedQtyPcs` seluruh hari + total `backlogPcs` = total demand
   mingguan (600).
2. Tidak ada total mingguan yang terulang di setiap hari.
3. Tidak ada demand yang hilang atau dihitung dua kali.
4. Agregasi per line dan per hari konsisten.

Dengan Opsi A (kode saat ini), total `plannedQtyPcs` antar hari = 3.600 untuk
demand 600 — demand tercatat 6 kali. Dengan Opsi B, total antar hari = 600,
tetapi `plannedQtyPcs` menjadi duplikat persis kolom
`Day.customerCollectQty` dan tidak menggambarkan hasil alokasi saat overload.

#### Konsekuensi

| Opsi | Konsekuensi |
|---|---|
| A | Demand tercatat berulang per hari; agregasi dan release salah bila dijumlahkan antar hari |
| B | Konservasi lolos, tetapi kolom redundan dengan `Day.customerCollectQty`; saat overload planned tidak mencerminkan pcs yang benar-benar diproduksi |
| C | Konservasi lolos; `backlogPcs` bermakna; konsisten dengan invarian Stage 1 "terpenuhi + backlog = demand" dan aturan rilis "release hanya untuk teralokasi" |

#### Keputusan user

```text
[x] Opsi A — total demand mingguan (perilaku kode saat ini)
[x] Opsi B — demand harian sebelum alokasi
[x] Opsi C — pcs teralokasi hari itu (S1 + S2); backlogPcs menyimpan sisa (rekomendasi) ✓ DIPILIH
[ ] Perlu pembahasan

Catatan user:
PQ-01 disetujui: plannedQtyPcs = pcs yang benar-benar dialokasikan (S1 + S2) pada hari tersebut. Backlog dicatat terpisah. Total alokasi + backlog = demand.

Nama: ______________________________  Tanggal: 2026-12-12
```

---

### PQ-02 — Baris Line Tanpa Unit pada Satu Tanggal

**Status: `BELUM DIJAWAB`**

#### Kondisi saat ini

Breakdown `lines` pada hasil kalkulasi harian memuat **semua** line plan di
**setiap** tanggal, termasuk tanggal di mana line tersebut tidak punya unit
(nilai 0). Persist kemudian mencocokkan setiap baris ini ke row
`WeeklyProductionPlanDay`; jika row hari tidak ada, persist gagal dengan error
"Day row not found".

#### Pilihan

**Opsi A — Tetap simpan baris dengan nilai 0** (rekomendasi)

Representasi line per tanggal konsisten: setiap line muncul di setiap tanggal,
dengan `plannedQtyPcs`/`s1Pcs`/`s2Pcs`/`backlogPcs` = 0 bila tidak ada unit.

**Opsi B — Hilangkan baris jika tidak ada unit**

Baris tanpa unit tidak ditulis dan tidak dikembalikan API. Persist harus
melewati tanggal tanpa unit, dan agregasi per line harus meng-handle baris
yang tidak ada.

#### Konsekuensi

| Opsi | Konsekuensi |
|---|---|
| A | Konsisten dan sederhana; konsumen API selalu menemukan baris per line per tanggal |
| B | Data lebih ramping, tetapi persist dan agregasi harus menangani baris yang hilang; risiko perubahan perilaku persist saat ini |

#### Keputusan user

```text
[x] Opsi A — tetap simpan baris dengan nilai 0 (rekomendasi) ✓ DIPILIH
[ ] Opsi B — hilangkan baris jika tidak ada unit
[ ] Perlu pembahasan

Catatan user:
PQ-02 disetujui: baris line tanpa unit pada tanggal tertentu tetap disimpan dengan nilai 0.

Nama: ______________________________  Tanggal: 2026-12-12
```

---

## BAGIAN 2 — MASTER DATA YANG HARUS DISEDIAKAN

Lima Part Number berikut masih memiliki `cycleTime = NULL`. Semua ditandai
`MASTER DATA REQUIRED`.

| Part Number | Cycle time resmi (detik/pcs) | Sumber data | Model/proses yang berlaku | Tanggal mulai berlaku | Pemilik data/pengesah | Status |
|---|---|---|---|---|---|---|
| 5220AU50 |  |  |  |  |  | `MASTER DATA REQUIRED` |
| 5220BA42 |  |  |  |  |  | `MASTER DATA REQUIRED` |
| 75110B000P |  |  |  |  |  | `MASTER DATA REQUIRED` |
| 75110C000P |  |  |  |  |  | `MASTER DATA REQUIRED` |
| 75114W000P |  |  |  |  |  | `MASTER DATA REQUIRED` |

Ketentuan pengisian:

1. Nilai harus angka positif dengan satuan detik per pcs.
2. Nilai harus berasal dari sumber resmi, bukan perkiraan.
3. Tulis model atau proses yang berlaku jika nilainya berbeda per model/proses.
4. Tulis tanggal mulai berlaku dan pemilik/pengesah.
5. Jangan memakai nilai global `pcsPerHour` atau nilai dari part lain.

Sesuai A-07 yang sudah **Accepted**, hanya Admin yang boleh mengubah cycle time
di Master Data. Perubahan dari role lain ditolak oleh sistem.

---

## BAGIAN 3 — KONFIGURASI OPERASIONAL

### 3.1 ShiftConfig

Standar yang sudah disetujui (Q-02, jangan dibuka ulang):

| Parameter | Shift 1 | Shift 2 |
|---|---:|---:|
| Normal | 480 menit | 420 menit |
| Overtime maksimum | 200 menit | 150 menit |
| Overtime di database saat audit | 9 menit | 150 menit |

**Temuan:** overtime Shift 1 di database adalah 9 menit, bukan 200 menit. Ini
ketidaksesuaian konfigurasi, bukan keputusan bisnis baru.

Tindakan yang disarankan: perbaiki nilai Shift 1 menjadi 200 menit secara
terkontrol dengan audit, setelah persetujuan implementasi. Jangan mengubah
database sekarang. Jangan melakukan seed ulang.

Pertanyaan konfigurasi:

```text
[ ] Setuju ShiftConfig menjadi sumber kapasitas resmi setelah S1 diperbaiki
[ ] Perlu pembahasan

Catatan user:
______________________________________________________________________

Nama: ______________________________  Tanggal: ____________________
```

### 3.2 ProductionCalendar

Saat ini belum ada kalender produksi resmi. Sistem memakai fallback Senin–Sabtu
tanpa hari libur. Fallback itu **belum menjadi kalender resmi** dan tidak boleh
dipakai untuk rencana produksi resmi.

Isi data berikut:

| Data | Isian |
|---|---|
| Hari kerja resmi | |
| Hari libur | |
| Aturan hari pengganti jika libur | |
| Sumber kalender | |
| Pemilik/pengesah kalender | |
| Tanggal mulai berlaku | |

Status: `PERLU DATA`.

---

## BAGIAN 4 — KEPUTUSAN YANG SUDAH ACCEPTED

Keputusan berikut sudah disetujui dan **tidak perlu dijawab ulang**.
**Status seluruh item di bagian ini: `SUDAH DIJAWAB`.**

| ID | Topik | Keputusan |
|---|---|---|
| A-01 | Overtime | S1 normal 480, overtime maksimum 200, total maksimum 680 menit. S2 normal 420, overtime maksimum 150, total maksimum 570 menit. |
| A-03 | Shift aktif | Kedua shift default jika ShiftConfig mengizinkan; Admin boleh membatasi shift di weekly plan. |
| A-04 | Kanban | Kanban utuh tidak dipecah antarshift; kanban parsial diperbolehkan sebagai satu unit. |
| A-05 | Overload | Admin boleh approve overload dengan alasan eksplisit; release hanya untuk qty yang teralokasi; backlog tetap dicatat. |
| A-07 | Cycle time permission | Hanya Admin yang boleh mengubah cycle time di Master Data; validasi di backend. |
| A-09 | Revisi released | Revisi released tidak otomatis membatalkan queue lama; wajib rekonsiliasi sebelum release berikutnya. |
| A-10 | Cakupan plan | Satu weekly plan mencakup semua Part Assy Robot G dalam periode. |
| A-11 | Periode collect | Mengikuti input Admin; validasi memakai ProductionCalendar. |

`DECISIONS.md` tidak diubah pada ronde ini.

---

## BAGIAN 5 — URUTAN KEPUTUSAN

Urutan ini mengikuti dependensi perhitungan:

1. **Tetapkan definisi cycle time dan efisiensi (A-08).**
   Alasan: keputusan ini mengubah semua nilai menit produksi.

2. **Lengkapi nilai cycle time Master Data.**
   Alasan: nilai resmi dibutuhkan sebelum produksi dihitung. Nilai harus sesuai
   definisi pada langkah 1.

3. **Putuskan formula buffer (A-02).**
   Alasan: buffer mengubah jumlah stok tersedia, jumlah pcs yang perlu
   diproduksi, dan jumlah kanban.

4. **Siapkan ProductionCalendar resmi.**
   Alasan: kalender menentukan tanggal kerja yang boleh dipakai.

5. **Tetapkan hubungan tanggal produksi dan collect (A-06) berdasarkan kalender.**
   Alasan: offset membutuhkan definisi hari kerja dan hari libur.

6. **Sinkronkan konfigurasi ShiftConfig dengan keputusan yang sudah Accepted.**
   Alasan: kapasitas shift menentukan alokasi S1/S2 dan batas overload.

7. **Tetapkan definisi `plannedQtyPcs` (PQ-01) dan baris line tanpa unit (PQ-02).**
   Alasan: nilai ini dipersist ke database dan dipakai agregasi serta release.

8. **Baru evaluasi ulang kalkulasi, alokasi, overload, dan backlog Stage 4.**
   Alasan: semua hasil sebelumnya belum valid selama input di atas belum final.

Jika keputusan awal diubah setelah alokasi dibuat, alokasi harus dihitung ulang.
Karena itu urutan di atas tidak boleh dibalik tanpa konsekuensi pengulangan.

---

## BAGIAN 6 — STATUS JAWABAN

Status di bawah ini adalah status awal saat dokumen dibuat. Perbarui setelah
user menjawab.

| Item | Topik | Status | Tanggal jawaban | Catatan |
|---|---|---|---|---|
| A-08 | Definisi cycle time dan efisiensi | `BELUM DIJAWAB` | | Tetap pending |
| A-02 | Buffer 4 jam | `SUDAH DIJAWAB` | 2026-12-17 | Deferred/no-buffer awal; jangan tambah formula buffer. A-02_PENDING dihapus dari `stage4ReadinessBlockers()` (2026-12-17) karena tidak ada formula buffer yang diimplementasikan; transaksi stok existing tidak diubah. |
| A-06 | Tanggal produksi vs collect | `BELUM DIJAWAB` | | Tetap pending; jangan aktifkan offset |
| MD-01 | Cycle time 5220AU50 | `SUDAH DIJAWAB` | 2026-12-17 | Nilai awal 57 detik/pcs; Admin boleh ubah; belum final konfirmasi bisnis |
| MD-02 | Cycle time 5220BA42 | `SUDAH DIJAWAB` | 2026-12-17 | Nilai awal 62 detik/pcs; Admin boleh ubah; belum final konfirmasi bisnis |
| MD-03 | Cycle time 75110B000P | `SUDAH DIJAWAB` | 2026-12-17 | Nilai awal 68 detik/pcs; Admin boleh ubah; belum final konfirmasi bisnis |
| MD-04 | Cycle time 75110C000P | `SUDAH DIJAWAB` | 2026-12-17 | Nilai awal 74 detik/pcs; Admin boleh ubah; belum final konfirmasi bisnis |
| MD-05 | Cycle time 75114W000P | `SUDAH DIJAWAB` | 2026-12-17 | Nilai awal 81 detik/pcs; Admin boleh ubah; belum final konfirmasi bisnis |
| CFG-01 | ShiftConfig S1/S2 | `PERLU DATA` | 2026-12-17 (target bisnis) | Target bisnis: S1 workHours 8, OT max 200; S2 workHours 7, OT max 150. Masih perlu Admin isi operatorCount S1/S2 aktual dan samakan nilai aktual di DB produksi (audit 2026-12-16: S1 OT=9, operatorCount S1/S2=0). |
| CFG-02 | ProductionCalendar resmi | `PERLU DATA` | 2026-12-17 (arah) | Default Senin-Jumat dipakai; Admin boleh edit hari kerja/libur/override. Masih perlu Admin simpan/konfirmasi AppSetting `production-calendar` resmi di DB produksi; selama belum disimpan tetap `CALENDAR_SOURCE` default preview. |
| PQ-01 | Definisi plannedQtyPcs | `SUDAH DIJAWAB` | 2026-12-12 | Opsi C: plannedQtyPcs = S1 + S2 teralokasi hari itu; backlogPcs = sisa |
| PQ-02 | Baris line tanpa unit | `SUDAH DIJAWAB` | 2026-12-12 | Opsi A: tetap simpan baris dengan nilai 0 |

Pilihan status: `BELUM DIJAWAB`, `SUDAH DIJAWAB`, `PERLU DATA`,
`PERLU PEMBAHASAN`.

---

## Persetujuan dokumen

Dokumen ini belum disetujui. Setelah seluruh keputusan dan data diisi:

```text
Nama pemilik proses : ______________________________
Jabatan             : ______________________________
Tanggal             : ______________________________
Tanda tangan        : ______________________________
```

Setelah disetujui, `DECISIONS.md` boleh diperbarui. Sebelum itu, jangan ada
perubahan source, schema, migration, konfigurasi, atau database.
