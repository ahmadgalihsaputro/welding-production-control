# Decisions — Weekly Production Planning Assy

Terakhir diperbarui: 2026-12-11
Sumber keputusan: instruksi pengguna 2026-12-10 dan hasil Stage 0.

## Status keputusan

| ID | Topik | Status |
|---|---|---|
| Q-01 | Sumber cycle time | **Accepted** |
| Q-02 | Overtime Shift 1 dan Shift 2 | **Accepted** |
| Q-03 | Struktur tabel weekly plan | **Accepted** |
| Q-04 | Nasib CollectPlan | **Accepted** |
| Q-05 | Pembagian hari kerja | **Accepted** |
| Q-06 | Hak akses stock adjustment | **Accepted** |
| Q-07 | Peran superuser | **Accepted** |

Catatan revisi 2026-12-10: Q-01 sampai Q-07 tidak berubah. Revisi Stage 1
mengoreksi algoritma pembagian shift dan status asumsi. Temuan review ada di
`STAGE-1-BUSINESS-RULES.md` bagian 24.

---

## Keputusan yang sudah berlaku

### Q-01 — Sumber cycle time (Accepted)

- `ProductionPart.cycleTime` adalah sumber resmi cycle time per Part Number.
- Satuan: detik per pcs.
- Cycle time harus spesifik per Part Number.
- Waktu produksi = quantity × cycle time.
- Qty per kanban dibaca dari Master Data:
  `KanbanPartConfig.quantity` → `ProductionPart.packaging` → `StockItem.packaging`.
- `production-capacity.pcsPerHour` tidak dipakai sebagai pengganti cycle time.
- `Routing.cycleTime` hanya dipakai untuk proses routing bila relasinya jelas.
- `ProductionPart.cycleTime` dan `Routing.cycleTime` tidak dijumlahkan otomatis.
- Cycle time kosong, nol, atau tidak valid menghasilkan status
  `MASTER_DATA_MISSING`.
- Part dengan status itu tidak boleh masuk release sampai Master Data diperbaiki.
- Tidak boleh memakai angka asumsi atau default global.
- UI Master Data menampilkan satuan detik/pcs dan Admin dapat mengelolanya.

Penyebab cycle time kosong:

- Sheet `Komposisi` tidak memiliki kolom cycle time. Setiap blok hanya berisi
  Line, Part Number, Standar Packaging, dan Max Store.
- `seed.ts` membaca `row[5]` (Assy) dan `row[10]` (Sub Assy), yaitu kolom spacer
  kosong. Komentar seed sendiri menandai kolom itu `(kosong)`.
- Karena itu 0 dari 5 part Assy memiliki cycle time. Sumber harus diisi lewat
  Master Data, bukan dari workbook.

### Q-02 — Overtime Shift 1 dan Shift 2 (Accepted)

| Parameter | Shift 1 | Shift 2 |
|---|---:|---:|
| Normal | 480 menit | 420 menit |
| Overtime maksimum | 200 menit | 150 menit |
| Maksimum | 680 menit | 570 menit |
| Jam desimal maksimum | 11,33 jam | 9,5 jam |

- 3,33 jam berarti 200 menit, bukan 3 jam 33 menit.
- 11,33 jam berarti 680 menit, bukan 11 jam 33 menit.
- 2,5 jam berarti 150 menit.
- Normal dan overtime disimpan sebagai bilangan bulat menit.
- Tidak ada pengurangan istirahat lagi dari kapasitas bersih ini.
- Overtime hanya dipakai bila workload memerlukannya.
- Shift 1 tidak boleh melebihi 680 menit.
- Shift 2 tidak boleh melebihi 570 menit.
- Nilai 9 menit di database adalah kesalahan konversi dan tidak boleh dipakai.

Koreksi data:

- Jangan update database produksi atau menjalankan seed tanpa persetujuan.
- Perubahan `ShiftConfig` harus punya audit trail di `AuditLog`.
- Ini bukan transaksi stok, jadi tidak membuat `LedgerEntry`.
- Sel Excel `Jam Kerja` G4 berisi 0,147916666666667 (General). Bila dianggap
  pecahan hari, hasilnya 213 menit; keputusan resmi tetap 200 menit. Sumber
  harus diselaraskan sebelum seed dijalankan.
- Konversi pecahan hari yang benar: `minutes = excelValue × 1440`.
  Jangan memakai `× 60`.

### Q-03 — Struktur tabel weekly plan (Accepted)

Gunakan tiga tabel terpisah:

1. `WeeklyProductionPlan`
2. `WeeklyProductionPlanLine`
3. `WeeklyProductionPlanDay`

`CollectPlan` tidak menjadi tabel utama weekly plan.

Ketentuan:

- Plan menyimpan periode collect, periode produksi, working days, revisi,
  status, pembuat, approver, releaser, timestamp, catatan, dan relasi revisi.
- Line menyimpan snapshot cycle time, qty per kanban, demand, kanban, menit,
  sumber Master Data, dan hasil validasi.
- Day menyimpan tanggal, shift, qty, kanban, menit, normal, overtime, spare,
  dan warning.
- Satu part boleh punya alokasi di kedua shift pada tanggal yang sama.
- Perubahan setelah approval tidak menimpa hasil yang dirilis.
- Revisi baru menyimpan relasi ke revisi sebelumnya.
- Queue dari revisi lama tetap menunjuk revisi asalnya.
- Release harus idempotent dan tidak membuat queue duplikat.
- Migration dan schema tidak dibuat pada Stage 1.

Rancangan lengkap ada di `STAGE-1-BUSINESS-RULES.md` bagian 15.

### Q-03a — Prinsip pembagian shift (revisi 2026-12-10)

Ini koreksi wajib, bukan asumsi baru. Keputusan pengguna:

- Tujuan pembagian workload adalah **sisa waktu produktif kedua shift seimbang**.
- Fase normal: `targetS1 = (M + 60) / 2`, `targetS2 = (M - 60) / 2` untuk `M >= 60`.
- Fase overtime: `R = M - 900`; untuk `R > 50`:
  `OT1 = (R + 50) / 2`, `OT2 = (R - 50) / 2`; untuk `R <= 50` overtime S1 dulu.
- Proporsi 480:420 dan 200:150 **tidak** dipakai untuk membagi workload.
- Sisa normal, sisa overtime, dan sisa total adalah tiga hal berbeda.
- Alokasi aktual memakai kanban utuh seluruh part, bukan pembulatan per part.

Rumus dan bukti ada di `STAGE-1-BUSINESS-RULES.md` bagian 11 sampai 13.

### Q-04 — Nasib CollectPlan (Accepted)

- `CollectPlan` tetap dipakai untuk workflow Collect dan data aktual scan.
- `WeeklyProductionPlan` menjadi sumber rencana produksi mingguan.
- `CollectPlan` tidak dihapus atau diganti.
- Saat release, `CollectPlan` di-upsert dengan `planPcs` dan `planKanban` dari
  weekly plan day.
- Counter scan (`scannedQty`, `overQty`, dan lainnya) tidak pernah ditimpa.
- `CollectPlan` tidak boleh menjadi sumber kedua yang bertentangan.
- Relasi dan aturan lengkap ada di `STAGE-1-BUSINESS-RULES.md` bagian 15.

### Q-05 — Pembagian hari kerja (Accepted)

- Default working days 5.
- Admin dapat mengubah menjadi 6 atau nilai lain.
- Production calendar tetap acuan hari kerja dan hari libur.
- Sabtu tidak otomatis masuk default lima hari.
- Jika Admin memilih 6 hari atau Sabtu, validasi calendar wajib.
- Input sebaiknya memilih tanggal produksi aktif, bukan hanya angka.

### Q-06 — Hak akses stock adjustment (Accepted)

- Hanya Admin yang boleh melakukan stock adjustment.
- Leader tidak boleh.
- Perubahan permission diperiksa di backend API, bukan hanya UI.
- Jangan mengubah permission yang tidak berkaitan.
- Semua adjustment tetap memakai ledger dan audit trail.

### Q-07 — Peran superuser (Accepted)

- Role `admin` yang ada mewakili superuser.
- Tidak perlu enum `superuser` baru.
- Role dan permission lain dipertahankan.
- Role duplikat tidak dibuat tanpa kebutuhan nyata.

---

## Keputusan teknis yang sudah berlaku

### D-01 — Fase pertama hanya Assy

Sub Assy, Press Part, Child Part, Bolt, dan Nut tidak diubah pada fase ini.

### D-02 — Perhitungan hanya di backend

Semua perhitungan rencana, kapasitas, pembagian shift, sisa, dan overload berada
di service backend. Frontend hanya menampilkan dan mengirim input.

### D-03 — Perubahan collect scan ditunda ke Stage 7

Sampai Stage 7, collect scan tetap membuat antrean dan Store Out seperti sekarang.
Perubahan memakai feature flag dan rencana rollback.

### D-04 — Semua perubahan stok lewat ledger

Tidak ada update `StockItem` langsung di luar `applyStockMovement` atau transaksi
yang menulis `LedgerEntry`.

### D-05 — Database `public` read-only selama audit dan desain

Test yang menulis ke database tidak dijalankan pada Stage 0 dan Stage 1.

### D-06 — Tidak ada commit atau push

Semua perubahan hanya di working tree sampai pengguna meminta.

### D-07 — Approve dan release tidak mengubah stok

Stok hanya berubah lewat scan collect (Store Out) dan print finalize (Store In),
serta adjustment baseline Stage 2 yang memakai ledger.

### D-08 — Plan menyimpan snapshot

Cycle time, qty per kanban, stok, kapasitas shift, dan hari kerja disimpan sebagai
snapshot agar perubahan Master Data tidak mengubah plan yang sudah disetujui.

### D-09 — Alokasi shift memakai subset-sum kanban utuh

Pembagian shift mengevaluasi kombinasi kanban utuh seluruh part (subset-sum atas
beban S1 dalam detik) untuk mendekati target sisa waktu. Setiap part tidak
dibulatkan sendiri-sendiri. Detail di `STAGE-1-BUSINESS-RULES.md` bagian 12.

### D-10 — Load leveling antarhari

Beban diukur dalam menit, bukan jumlah kanban. Unit dipindah antarhari memakai
kanban utuh sampai selisih beban minimum atau tidak ada perpindahan feasible.
Backlog dicatat eksplisit. Detail di bagian 10.

### D-11 — Empat jenis sisa kapasitas

`normalSpareMinutes`, `overtimeUsedMinutes`, `overtimeSpareMinutes`, dan
`totalSpareMinutes` disimpan terpisah. Satu field `spareMinutes` tidak dipakai.

### D-12 — Feature flag mencegah antrean ganda

`weekly-plan-release-mode` (`disabled`/`dry-run`/`enabled`) dan
`collect-queue-mode` (`legacy`/`store-out-only`). Release operasional hanya bila
collect sudah `store-out-only`. Detail di bagian 14.5.

### D-13 — Relasi plan-line-day hierarkis

`Plan → Line → Day`. Plan tidak punya FK langsung ke Day. Revisi memakai
`previousRevisionId` unik agar satu revisi hanya punya satu penerus. Detail di
bagian 15.

---

## Asumsi yang sudah diputuskan (Finalisasi 2026-12-11)

### Accepted

| ID | Topik | Keputusan |
|---|---|---|
| A-01 | Overtime | S1 normal 480, OT max 200, total max 680. S2 normal 420, OT max 150, total max 570. Excel 213 menit dan DB 9 menit adalah ketidaksesuaian data; jangan seed atau ubah DB tahap ini. Konfirmasi ulang user 2026-12-17: target bisnis S1 workHours 8 / OT max 200; S2 workHours 7 / OT max 150. Jumlah operator S1/S2 tetap perlu diisi Admin di DB produksi. |
| A-03 | Shift aktif | Kedua shift default jika ShiftConfig mengizinkan; Admin boleh batasi shift di weekly plan; kapasitas dihitung ulang. |
| A-04 | Kanban | Kanban utuh tidak dipecah antarshift; parsial diperbolehkan sebagai satu unit; total pcs demand terjaga. |
| A-05 | Overload | Admin boleh approve overload dengan alasan eksplisit; release hanya untuk qty teralokasi; backlog tetap dicatat dan tidak hilang. |
| A-07 | Cycle time permission | Hanya Admin yang boleh ubah cycle time di Master Data; validasi di backend. |
| A-09 | Revisi released | Tidak otomatis batalin queue lama; wajib rekonsiliasi sebelum release revisi berikut; tidak boleh double production. |
| A-10 | Cakupan plan | Satu weekly plan mencakup semua Part Assy Robot G dalam periode. |
| A-11 | Periode collect | Mengikuti input Admin; validasi pakai ProductionCalendar. |

### Tetap Proposed

| ID | Topik | Usulan | Status |
|---|---|---|---|
| A-06 | Tanggal produksi | Satu hari kerja sebelum customer collect | Proposed — belum Accepted; jangan aktifkan rumus ini |
| A-12 | Unplanned Collect | Catat tanpa QueueItem, Store Out tetap sekali | Proposed — belum Accepted; jangan ubah workflow Collect scan |

### Tetap Pending / dikonsolidasikan (2026-12-17)

| ID | Topik | Status | Catatan |
|---|---|---|---|
| A-02 | Buffer 4 jam | **Deferred / no-buffer awal (selaras gate)** | Keputusan pengguna 2026-12-17: tahap awal tidak memakai buffer 4 jam; jangan tambah formula buffer. Mekanisme transaksi stok existing tetap berlaku. `StockItem.buffer` dan `safetyStock` existing tidak diubah. `A-02_PENDING` dihapus dari `stage4ReadinessBlockers()` pada 2026-12-17 agar gate tidak memblokir keputusan yang sudah final untuk scope awal; tidak ada perubahan stock/ledger/queue logic. Blocker lain tetap aktif. |
| A-08 | Efisiensi 85% / arti cycle time | **Accepted initial (2026-12-17): Opsi A.** Cycle time tersimpan = efektif. Rumus: `menit = qty * cycleTimeSeconds / 60` langsung. Tidak pakai faktor 0.85, tidak koreksi ganda. 5 nilai awal tetap provisional/editable Admin. | `A-08_PENDING` dihapus dari gate; `CYCLE_TIMES_PROVISIONAL` tetap. |

---

### Bukti A-02 dari source code (tetap berlaku)

- `StockItem.buffer` bertipe `Int`, nilai seed selalu `0` (`seed.ts` baris `buffer: 0`).
- `StockItem.safetyStock` dihitung `max(packaging, ceil(maxStore × 0.15))`
  (`seed.ts` baris 405 dan 502). Jadi 15% dari max store, bukan durasi 4 jam.
- `InventoryLocation` hanya punya `capacity Int`; tidak ada field jam buffer.
- `BufferItem.waitingMinutes` adalah waktu tunggu box, bukan cadangan produksi.
- Tidak ditemukan kode "buffer 4 jam" di backend maupun frontend.

Kesimpulan: rumus `store − safetyStock` **belum boleh** ditetapkan final untuk keperluan buffer.

---

## Stage 2 — keputusan implementasi (2026-12-11)

| ID | Topik | Keputusan |
|---|---|---|
| S2-01 | Permission adjustment | Hanya Admin. Route memakai `requireRole('admin')`; test peran menolak leader dan operator. |
| S2-02 | Rumus baseline | `delta = hitung fisik − store sistem`; `newStore` absolut; hasil akhir = hitung fisik; tidak boleh negatif. |
| S2-03 | Ledger | Tidak ada mekanisme stok kedua. Semua perubahan lewat `applyStockMovement` → `LedgerEntry` type `Adjustment`. |
| S2-04 | Audit | Satu transaksi menulis `LedgerEntry` dan `AuditLog` (part, delta, alasan, idempotency key). Aktor ada di `LedgerEntry.user` karena `AuditLog` tidak punya kolom user. |
| S2-05 | Idempotency | `idempotencyKey` opsional; cek di dalam transaksi setelah `SELECT ... FOR UPDATE`. Audit menyimpan `sig:store-<target>`/`sig:qty-<delta>` + `idem:<key>`. Duplikat hanya dianggap operasi sama bila part dan signature cocok (`DUPLICATE_SAME_OPERATION`); selain itu `IDEMPOTENCY_CONFLICT`. Tanpa perubahan schema. |
| S2-06 | Delta nol | Ditolak 400, tidak membuat transaksi kosong. |
| S2-07 | Buffer | Tidak dihitung, tidak diubah. A-02 tetap Pending dan hanya memblokir kalkulasi buffer otomatis. |
| S2-08 | Input fisik | Kosong, pecahan, negatif, dan teks invalid. Nol hanya valid bila diketik eksplisit. Simpan diblokir selama ada input invalid. |
| S2-09 | Pending changes | Dihitung dari seluruh data stok, bukan hasil filter. Filter hanya memengaruhi tabel. Jumlah pending di luar filter ditampilkan. |
| S2-10 | Database safety | Test backend yang menyentuh database `public` dilarang. Hanya unit test tanpa koneksi, frontend test, typecheck, build, dan `prisma validate`. Uji konkurensi hanya bila ada database uji terisolasi. Audit DB wajib read-only. |
