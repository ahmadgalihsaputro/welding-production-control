# Stage 4 Business Readiness Audit

Tanggal: 2026-12-12
Sifat: **READ-ONLY**. Tidak ada perubahan source, schema, migration, config, `.env`, atau data.
Tidak ada commit atau push. Stage 5/6 tidak disentuh.

## 1. Tujuan dan metode

Audit ini menjawab satu pertanyaan: apakah Stage 4 sudah layak dipakai untuk
perencanaan produksi nyata, bukan hanya lulus test.

Metode:

- Membaca dokumen Stage 1, Stage 4, dan `DECISIONS.md`.
- Membaca source engine dan route.
- Inspeksi read-only database produksi `wpc` dan database uji `wpc_test_20261212`.
- Menjalankan verifikasi algoritma read-only yang sudah ada (`verify-stage4.ts`)
  dan unit test yang ada. Tidak menjalankan test yang menulis ke `wpc`.

Lulus unit/integration test **tidak** disamakan dengan siap operasional. Test
membuktikan rumus berjalan pada input buatan. Test tidak membuktikan Master Data,
kalender, shift, atau keputusan bisnis sudah benar.

## 2. Dokumen dan source yang diperiksa

Dokumen:

- `STAGE-1-BUSINESS-RULES.md` §6 (stok), §7 (konversi waktu), §8 (kanban),
  §9 (tanggal produksi dan A-06), §10 (load leveling), §11–§13 (shift, spare,
  alokasi), §20–§22 (test dan status keputusan).
- `STAGE-4-PRODUCTION-PLANNING-ENGINE.md` §1 (blocker), §6 (A-02/A-06/A-08),
  §13 (verifikasi algoritma).
- `DECISIONS.md` baris 247–257 (A-06, A-02, A-08) dan Q-02 (overtime).
- `PROGRESS.md`, `NEXT-STEP.md`, `TEST-REPORT.md` §Stage 4.

Source:

- `backend/src/services/productionPlanning.service.ts`
- `backend/src/lib/kanbanAllocation.ts`
- `backend/src/lib/weeklyPlan.ts`
- `backend/src/lib/productionCalendar.ts`
- `backend/src/routes/weeklyPlan.ts`
- `backend/prisma/schema.prisma`
- `backend/prisma/migrations/20261212000000_add_stage4_allocation_fields/migration.sql`

## 3. Ringkasan eksekutif

Stage 4 **belum siap operasional**. Algoritma inti ada dan terbukti, tetapi empat
lapisan bisnis belum tersambung:

1. Demand produksi memakai `customerCollectQty` langsung. Stok, safety stock, dan
   buffer tidak pernah dikurangi. A-02 belum dijawab.
2. `productionDate = collectDate`. A-06 masih Proposed.
3. Cycle time dipakai apa adanya tanpa faktor 85%. A-08 masih Pending.
4. Shift dan kalender tidak dibaca dari konfigurasi. Keduanya di-hard-code.

Selain itu, alur approval dan release belum ada. Migration Stage 4 belum masuk
produksi `wpc`.

## 4. Hasil A-02, A-06, A-08

### 4.1 A-02 — Buffer 4 jam

Status dokumen: **Pending** (`DECISIONS.md` baris 256; Stage 1 baris 148–167).

Bukti:

- Tidak ada field durasi buffer 4 jam di Master Data. `StockItem.buffer` adalah
  angka pcs, baseline Assy 0. `InventoryLocation` hanya punya `capacity`.
- `safetyStock` dihitung `max(packaging, ceil(maxStore × 0.15))`. Itu batas status
  stok, bukan durasi 4 jam (Stage 1 §6.1–§6.2).
- Engine tidak menghitung stok sama sekali. `calculatePlanProduction` membangun
  unit langsung dari `day.customerCollectQty`
  (`productionPlanning.service.ts:316–322`).
- Schema Stage 4 punya `availableStockPcs`, `safetyStockPcs`, `netRequirementPcs`
  (`schema.prisma:299–301`), tetapi **tidak ada satu pun penulisan** ke field itu
  di `backend/src` (grep 0 hasil).
- Rencana Stage 4 §6.1 mewajibkan `availableStockPcs = null` dan warning
  `BUFFER_NOT_CONFIGURED`. Keduanya **tidak diimplementasikan** (grep 0 hasil).

Kesimpulan A-02: **TIDAK DAPAT DIVERIFIKASI sebagai siap**, karena definisi buffer
belum ada. Kode juga belum memakai buffer dalam bentuk apa pun. Ini bukan sekadar
field kosong: engine melewati pengurangan stok seluruhnya.

### 4.2 A-06 — Tanggal produksi vs tanggal collect

Status dokumen: **Proposed**, belum Accepted (`DECISIONS.md` baris 249; Stage 1
§9.3a baris 252–285). Usulan: satu hari kerja sebelum collect.

Bukti:

- `productionPlanning.service.ts:337`: komentar
  `productionDate = collectDate until A-06 is accepted`.
- `productionPlanning.service.ts:346–347`: `collectDate = productionDate // Until A-06 decided`.
- `deadline` unit juga diisi `collectDate` (`:321`).
- Tidak ada penerapan offset dan tidak ada pembacaan `ProductionCalendar` di
  jalur kalkulasi.

Kesimpulan A-06: **BELUM DITERAPKAN**. Perilaku sekarang adalah offset 0, bukan
usulan satu hari kerja. Ini sesuai aturan "jangan mengarang offset", tetapi
artinya Stage 4 belum memenuhi aturan tanggal produksi yang diusulkan.

### 4.3 A-08 — Efisiensi 85%

Status dokumen: **Pending** (`DECISIONS.md` baris 257).

Bukti:

- `productionSeconds = quantityPcs × cycleTimeSeconds` (Stage 1 §7).
- Engine memakai `ProductionPart.cycleTime` langsung
  (`productionPlanning.service.ts:312–313`, `:459–460`).
- Tidak ada `0.85`, `85%`, atau `efficiency` di source kalkulasi. Satu-satunya
  kemunculan adalah komentar blocker di `routes/weeklyPlan.ts:361`.
- Tidak ada bukti cycle time Master Data sudah termasuk efisiensi 85%.

Kesimpulan A-08: **TIDAK DAPAT DIVERIFIKASI**. Baik "sudah termasuk" maupun
"belum termasuk" tidak punya bukti. Engine memakai nilai mentah, sehingga hasil
bisa kelebihan atau kekurangan kapasitas tergantung jawaban A-08.

## 5. Master Data: cycle time ProductionPart

Inspeksi read-only `wpc`, part `line = 'Robot G' AND type = 'Assy'`:

| Part Number | Packaging | cycleTime | Status |
|---|---:|---|---|
| 5220AU50 | 39 | NULL | active |
| 5220BA42 | 39 | NULL | active |
| 75110B000P | 25 | NULL | active |
| 75110C000P | 25 | NULL | active |
| 75114W000P | 35 | NULL | active |

Semua 5 part eligible punya `cycleTime = NULL`.

Dampak langsung:

- `buildKanbanUnits` mengembalikan `units: []` dengan issue `CYCLE_TIME_MISSING`
  (`kanbanAllocation.ts:100–108`).
- `lineMasterDataStatus` mengembalikan `MASTER_DATA_MISSING` /
  `CYCLE_TIME_MISSING` (`weeklyPlan.ts:98–103`).
- Semua hari berakhir `MASTER_DATA_MISSING`. Alokasi shift tidak bisa bermakna.
- `operationalReady` akan `false` karena master data hilang, tetapi lihat §8.3:
  pemeriksaan itu tidak mencakup blocker lain.

Kesimpulan: **BLOCKED**. Stage 4 tidak bisa dipakai untuk part nyata sebelum
cycle time diisi dan diverifikasi. Jangan mengisi nilai perkiraan, nilai global
`pcsPerHour`, atau nilai dari part lain.

## 6. ShiftConfig

Inspeksi read-only `wpc`:

| Name | start | end | workHours | maxOvertimeMinutes | active |
|---|---|---:|---:|---:|---|
| Shift 1 | 07:30 | 16:30 | 8 | **9** | true |
| Shift 2 | 20:30 | 04:30 | 7 | 150 | true |

Temuan:

- `Shift 1.maxOvertimeMinutes = 9` adalah data salah yang sudah diketahui. Q-02
  Accepted menetapkan nilai resmi **200** menit. Nilai DB 9 tidak boleh dipakai.
- `Shift 2.maxOvertimeMinutes = 150` sesuai Q-02.
- Engine **tidak membaca** `ShiftConfig`. Kapasitas di-hard-code:
  `SHIFT_CAPACITY_S1 = { NORMAL: 480, OVERTIME: 200, MAX: 680 }`,
  `SHIFT_CAPACITY_S2 = { NORMAL: 420, OVERTIME: 150, MAX: 570 }`
  (`productionPlanning.service.ts:35–36`). Nilai ini cocok dengan Q-02, bukan
  dengan DB S1 = 9.
- `getActiveShift()` selalu mengembalikan `{ s1Active: true, s2Active: true }`
  (`:247`). Status `active` di DB tidak dibaca.
- Library `kanbanAllocation` sudah mendukung shift nonaktif, tetapi service tidak
  pernah mengirim status nonaktif.

Kesimpulan: **KONSISTEN DENGAN Q-02, TIDAK TERHUBUNG KE KONFIGURASI**. Hari ini
tidak ada perbedaan hasil karena kedua shift aktif. Namun perubahan ShiftConfig
tidak akan memengaruhi kalkulasi, dan perbaikan data S1 = 200 tidak akan terbaca
sampai engine diubah.

## 7. ProductionCalendar

Temuan:

- Tidak ada tabel/model `ProductionCalendar` di schema. Kalender disimpan sebagai
  `AppSetting` dengan key `production-calendar`
  (`productionCalendar.ts:16`, `:41–44`).
- Key `production-calendar` **tidak ada** di `wpc`. Keys yang ada: `backup`,
  `notifications`, `preferences`, `printing`.
- Default kalender: `workdays: [1,2,3,4,5,6]`, `holidays: []`
  (`productionCalendar.ts:10–13`).
- Engine kalkulasi **tidak memanggil** `loadProductionCalendar`. Ia meng-hard-code
  `workdays: [1,2,3,4,5,6]`, `holidays: []`
  (`productionPlanning.service.ts:338–342`). Nilainya kebetulan sama dengan
  default, tetapi bukan pembacaan konfigurasi.
- Akibatnya hari libur resmi tidak pernah mengecualikan tanggal produksi.
- Stage 1 §9.1 mewajibkan tanggal lolos production calendar dan hari libur tidak
  boleh dipakai. Syarat itu belum terpenuhi secara operasional.

Kesimpulan: **TIDAK ADA KALENDER RESMI**. Perilaku sekarang adalah default
Senin–Sabtu tanpa libur. Jangan menganggap ini kalender yang disetujui.

## 8. Konsistensi algoritma Stage 4

### 8.1 Diimplementasikan dan terbukti

- Shift balancing §11: fase normal, overtime, overload; target S1/S2; empat jenis
  spare per shift. Unit test `tests/unit/productionPlanning.test.ts` mencakup
  batas 40/60/200/780/900/950/1000/1060/1150/1200/1250/1300/2000.
- Alokasi kanban: unit utuh dan parsial, subset-sum DP, backlog DP pilih pcs
  minimum, load leveling. Unit test `kanbanAllocation.test.ts` lulus.
- Verifikasi independen `verify-stage4.ts`: 57/57 cek lulus, termasuk M=1000
  (550/450) dan overload M=1300 (backlog 50 menit/50 pcs, split 680/570).
  Catatan: skrip ini read-only, tanpa DB.
- Persistence: transaksi, anti-duplikat 409 kecuali overwrite, `backlogPcs`,
  `hasOverload`. Test `stage4Persist.test.ts` 5/5 lulus di `wpc_test_20261212`.

### 8.2 Diimplementasikan tetapi tidak tersambung

| Bagian | Kondisi |
|---|---|
| Shift aktif | Library mendukung nonaktif; service hard-code dua shift aktif. |
| Kalender | Library `loadProductionCalendar` ada; service tidak memakainya. |
| Tanggal produksi | Kolom `productionDate` ada; nilai = `collectDate`. |
| `operationalReady` | Hanya memeriksa master data, bukan A-02/A-06/A-08/kalender/shift. |

### 8.3 Diimplementasikan tetapi belum diverifikasi operasional

- `operationalReady` bisa bernilai `true` bila semua cycle time terisi, meskipun
  A-02, A-06, A-08, kalender resmi, dan S1 overtime belum beres. Komentar di
  `routes/weeklyPlan.ts:359–362` menyebut semua blocker, tetapi kode hanya
  memeriksa `daysWithMasterDataMissing` dan `masterDataIssues`.
- Perilaku hari libur dan shift nonaktif belum pernah diuji dengan data
  konfigurasi nyata, hanya dengan input buatan.

### 8.4 Belum diimplementasikan

| Fitur | Bukti |
|---|---|
| Pengurangan stok / net requirement | `availableStockPcs`, `safetyStockPcs`, `netRequirementPcs` tidak pernah ditulis. Demand = collect qty. |
| Warning `BUFFER_NOT_CONFIGURED` | Tidak ada di source. |
| Endpoint approve | Tidak ada. Route hanya list, detail, create, patch, calculate, cancel (`routes/weeklyPlan.ts:55–492`). |
| Kolom approver | `approvedById`/`approvedAt` tidak ada di schema. |
| Endpoint release | Tidak ada. `releaseKey`/`releasedAt` ada di Day tetapi tidak dipakai. |
| Production window | `productionStart`/`productionEnd` ada di schema, tidak diisi oleh create/calculate. |

### 8.5 Terblokir keputusan bisnis

- A-02: definisi buffer dan apakah `safetyStock` sudah termasuk.
- A-06: offset dan dasar hari (kalender vs hari kerja).
- A-08: apakah cycle time sudah termasuk efisiensi 85%.

## 9. Keputusan bisnis yang masih terbuka

| ID | Topik | Status | Dampak langsung |
|---|---|---|---|
| A-02 | Buffer 4 jam: satuan, field, apakah termasuk `safetyStock` | **Pending** | Engine belum mengurangi stok; tidak ada buffer |
| A-06 | Offset tanggal produksi dan dasar hari | **Proposed** | `productionDate = collectDate` |
| A-08 | Efisiensi 85% sudah termasuk atau belum | **Pending** | Cycle time dipakai mentah |
| A-01 | Overtime S1 resmi 200 vs DB 9 | Pekerjaan data | Engine hard-code 200; DB tidak dibaca |
| — | Pengisian cycle time 5 part Assy | Pekerjaan data | Semua part `MASTER_DATA_MISSING` |
| — | Kalender produksi resmi (hari kerja + libur) | Belum ada | Default Senin–Sabtu, tanpa libur |
| — | Kebijakan approval overload | Belum ada | Tidak ada endpoint/kolom |
| — | Kebijakan release ke production queue | Belum ada | Tidak ada endpoint/logika |

## 10. Verdict per kapabilitas

| Kapabilitas | Verdict | Alasan |
|---|---|---|
| Draft calculation (preview, `persist=0`) | **CONDITIONAL GO** untuk teknis; **NO-GO** untuk bisnis | Kalkulasi berjalan dan read-only, tetapi output memakai collect qty tanpa stok, `productionDate = collectDate`, kalender default, dan semua part saat ini `MASTER_DATA_MISSING`. Hanya boleh dipakai sebagai preview berlabel, bukan rencana produksi. |
| Allocation persistence | **CONDITIONAL GO** | Mekanisme terbukti 5/5 di `wpc_test_20261212`. Di produksi `wpc` belum bisa: kolom Stage 4 belum ada (migration belum diterapkan). Hasil juga mewarisi asumsi yang belum disetujui. |
| Overload approval | **NO-GO** | Tidak ada endpoint approve, tidak ada kolom approver, tidak ada status approval. `hasOverload` hanya flag hasil hitung. |
| Production release | **NO-GO** | Tidak ada endpoint release. `releaseKey`/`releasedAt` tidak dipakai. Tidak ada pembuatan QueueItem dari plan. |
| Stage 4 production migration | **CONDITIONAL GO** | Migration bersifat aditif dan semua kolom nullable, jadi aman secara teknis setelah persetujuan eksplisit. Namun menerapkannya tidak membuat Stage 4 siap operasional. Jangan dianggap sebagai tanda GO bisnis. |

## 11. Dokumen yang diperbarui

- `STAGE4-READINESS-AUDIT.md` — dokumen ini (baru).
- `PROGRESS.md` — status Stage 4 dan blocker diperbarui.
- `NEXT-STEP.md` — urutan tindakan berdasarkan temuan audit diperbarui.

Tidak ada dokumen Stage 1, Stage 4, `DECISIONS.md`, `TEST-REPORT.md`, atau
`CHANGELOG.md` yang diubah.

## 12. Konfirmasi nol perubahan

Audit ini tidak melakukan:

- perubahan source, schema, migration, atau config;
- perubahan `.env` atau `DATABASE_URL`;
- INSERT/UPDATE/DELETE/UPSERT/seed/reset/truncate/drop/DDL pada database mana pun;
- perubahan Master Data, ShiftConfig, ProductionCalendar, atau AppSetting;
- penghapusan `wpc_test_20261212`;
- pekerjaan Stage 5 atau Stage 6;
- commit atau push.

Semua query ke `wpc` dan `wpc_test_20261212` bersifat baca-saja.
