# Logika Utama Weekly Schedule — Distribusi Order ke Hari Kerja, Shift, dan Kelipatan Packaging

Status: **acuan utama pengembangan fitur Weekly Schedule** (keputusan pemilik, 2026-12-19).
Dokumen ini menggantikan aturan lama yang membagi PCS rata per hari lalu membagi shift secara greedy tanpa memperhitungkan jam kerja normal shift dan kelipatan packaging.

## 1. Istilah dan satuan

- **Packaging / qty std / kanban / pallet**: `ProductionPart.packaging` (qty per kanban) dari Master Data. Semua pembulatan produksi memakai kelipatan angka ini. Contoh: item `5220BA42` dengan qty std `39` → unit produksi kelipatan `39` pcs.
- **Order mingguan / Qty Collect**: total demand satu PN pada periode rencana.
- **Hari kerja**: jumlah tanggal collect kerja pada periode rencana (`H`).
- **Shift 1 dan Shift 2**: kapasitas normal mengikuti `ShiftConfig.workHours` Q-02, yaitu Shift 1 = **8 jam**, Shift 2 = **7 jam**. Rasio pembagian adalah **8 : 7**.
- **Pembulatan packaging**: ke kelipatan packaging terdekat, dengan nilai tepat setengah dibulatkan ke atas (half-up). Contoh: target 136,5 pcs dengan packaging 39 → 136,5/39 = 3,5 → 4 box = 156 pcs.

## 2. Algoritma dasar (per PN)

Untuk satu PN dengan order `Q`, jumlah hari kerja `H`, packaging `P`, jam normal Shift 1 `W1 = 8`, dan jam normal Shift 2 `W2 = 7`:

1. Hitung rata-rata produksi per hari kerja:
   `harian = Q / H`
2. Bagi target harian ke shift menurut proporsi jam kerja normal:
   - `targetS1 = harian × W1 / (W1 + W2)`
   - `targetS2 = harian × W2 / (W1 + W2)`
3. Bulatkan target tiap shift ke kelipatan packaging terdekat (half-up):
   - `rencanaS1 = roundHalfUp(targetS1 / P) × P`
   - `rencanaS2 = roundHalfUp(targetS2 / P) × P`
4. Target harian tersebut dipakai **rata untuk setiap hari kerja** dalam periode rencana.
5. Total rencana mingguan:
   `totalRencana = H × (rencanaS1 + rencanaS2)`

Catatan:
- Overtime tidak dipakai sebagai dasar rasio pembagian; rasio memakai jam kerja normal Q-02 (`8 : 7`).
- Jika hanya satu shift yang aktif, seluruh target dibagi ke shift aktif tersebut lalu dibulatkan ke kelipatan packaging.
- Untuk multi-PN, perhitungan dilakukan per PN terlebih dahulu; kapasitas harian per shift adalah penjumlahan target seluruh PN pada tanggal tersebut.

## 3. Aturan kelebihan (overproduksi) dan kekurangan

### 3.1 Overproduksi diperbolehkan

Jika `totalRencana > Q`, selisihnya adalah **kelebihan produksi / stok jadi** dan **diperbolehkan**. Kelebihan bukan backlog. Pembulatan ke atas tidak boleh dikoreksi dengan mengurangi produksi di bawah hasil pembulatan.

### 3.2 Kekurangan wajib ditutup minimal 1 box

Jika `totalRencana < Q`, produksi tidak boleh dibiarkan kurang. Tambahkan box seperlunya (minimal `ceil((Q - totalRencana) / P)` box) ke Shift 1, atau ke shift aktif yang tersedia bila Shift 1 tidak aktif/tidak layak, sehingga total rencana mingguan menjadi **≥ Q**. Default penempatan: ditambahkan pada hari terakhir periode agar hari lain tetap rata. Setelah ditambahkan, kelebihan yang timbul tetap diperlakukan sebagai overproduksi.

Dengan demikian tidak ada demand yang hilang hanya karena pembulatan; selisih kurang tidak dijadikan backlog.

## 4. Contoh wajib

### Contoh A — 1170 pcs, 4 hari kerja, packaging 39

- `harian = 1170 / 4 = 292,5` pcs.
- `targetS1 = 292,5 × 8/15 = 156` → `156 / 39 = 4,0` → **156 pcs** (4 box).
- `targetS2 = 292,5 × 7/15 = 136,5` → `136,5 / 39 = 3,5` → half-up → 4 box → **156 pcs**.
- Target per hari: **Shift 1 = 156 pcs, Shift 2 = 156 pcs** (total 312 pcs/hari).
- Total 4 hari: `4 × 312 = 1248` pcs → lebih `78` pcs (2 box) dari order 1170 → **overproduksi diperbolehkan**.

### Contoh B — 1365 pcs, 4 hari kerja, packaging 39

- `harian = 1365 / 4 = 341,25` pcs.
- `targetS1 = 341,25 × 8/15 = 182` → kelipatan 39 terdekat = **195 pcs** (5 box; selisih ke 156 = 26, ke 195 = 13).
- `targetS2 = 341,25 × 7/15 = 159,25` → kelipatan 39 terdekat = **156 pcs** (4 box; selisih 3,25 ke 156 vs 35,75 ke 195).
- Target per hari: **Shift 1 = 195 pcs, Shift 2 = 156 pcs** (total 351 pcs/hari).
- Total 4 hari: `4 × 351 = 1404` pcs → lebih `39` pcs (1 box) dari order 1365 → **overproduksi diperbolehkan**.
- Shift 1 lebih banyak dari Shift 2 karena jam kerja normal Shift 1 (8 jam) lebih panjang dari Shift 2 (7 jam).

### Contoh C — kekurangan pembulatan: 500 pcs, 4 hari kerja, packaging 39

- `harian = 125` pcs.
- `targetS1 = 125 × 8/15 = 66,667` → kelipatan 39 terdekat = **78 pcs** (2 box).
- `targetS2 = 125 × 7/15 = 58,333` → kelipatan 39 terdekat = **39 pcs** (1 box).
- Total per hari = 117 pcs; total 4 hari = `468` pcs → kurang `32` pcs dari order 500.
- Wajib ditambah **1 box** (39 pcs) ke Shift 1 (default hari terakhir) → total rencana menjadi `507` pcs ≥ 500 pcs. Kelebihan 7 pcs adalah overproduksi yang diperbolehkan.

## 5. Batasan yang tetap berlaku

- Partial box hanya boleh diproduksi bila opsi Partial Box diaktifkan secara eksplisit; default adalah box utuh kelipatan packaging.
- Data historis Qty Collect yang sudah tersimpan tidak boleh diam-diam didistribusikan ulang.
- Revision concurrency, audit snapshot, dan Stage 4 gate (persist/approval/release tetap terkunci sampai diaktifkan) wajib dipertahankan.
- Perubahan Master Data pengguna dan database kantor/produksi tidak boleh dilakukan; pengujian integrasi hanya pada database test terisolasi.
- Pengecekan kapasitas/cycle time existing (overload, overtime, backlog karena kapasitas tidak cukup) tetap menjadi validasi kelayakan. Aturan di atas menetapkan **target pembagian order ke hari dan shift**; kekurangan kapasitas nyata tidak boleh ditutupi dengan mengubah angka target secara diam-diam.

## 6. Perbedaan dengan implementasi lama (2026-12-19)

- Implementasi lama: `distributeDays()` membagi total order ke hari kerja dulu (box utuh), lalu `computePlanAllocations()` mengalokasikan unit per shift secara greedy dan menyeimbangkan PCS antarshift tanpa rasio jam kerja normal.
- Logika baru: rata-rata harian dihitung dari total order ÷ jumlah hari kerja, dibagi ke shift dengan rasio normal **8 : 7**, lalu tiap shift dibulatkan ke kelipatan packaging terdekat (half-up), dengan overproduksi diperbolehkan dan kekurangan ditutup minimal 1 box ke Shift 1.
- Implementasi kode dan test untuk logika baru ini belum dilakukan; dokumen ini menjadi acuan sebelum perubahan kode berikutnya.

## 7. Prasyarat data agar rencana dapat dihitung

- `ShiftConfig` aktif: `Shift 1` workHours 8 dan `Shift 2` workHours 7; `operatorCount > 0` untuk shift yang dipakai; batas lembur Q-02: Shift 1 maksimal 200 menit, Shift 2 maksimal 150 menit.
- AppSetting `production-calendar` sudah disimpan agar kalender produksi bukan fallback preview.
- Packaging setiap PN harus valid (integer > 0) di Master Data.
