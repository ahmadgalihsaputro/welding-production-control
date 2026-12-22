# Stage 4 — Rencana Rekonsiliasi Produksi dan Kesiapan Konfigurasi

Audit read-only, 2026-12-16. **NO-GO untuk deploy langsung dan aktivasi Stage 4.** Dokumen ini tidak mengotorisasi eksekusi. Prosedur operator dan backup dirinci di [runbook produksi](./STAGE4-PRODUCTION-DEPLOYMENT-RUNBOOK.md).

## Addendum Audit Produksi — 2026-12-17: BLOCKED Sebelum Query

Audit ulang produksi tidak dapat dimulai. Runbook mensyaratkan runner produksi dengan kredensial terkelola; runner itu tidak tersedia pada proses ini. `DATABASE_URL` tidak tersedia, `.env` tidak dibaca, dan `psql` tidak tersedia. Audit berhenti sebelum query apa pun. Identitas `wpc/public`, host/server, `transaction_read_only`, `_prisma_migrations`, schema, dan sequence **belum diverifikasi ulang**. Angka 27/30 dan `MAX(no)=5` di bawah hanya bukti historis 2026-12-16, bukan kondisi terkini.

Paket audit manual telah disiapkan untuk runner terkelola: [instruksi dan template laporan](./STAGE4-PRODUCTION-READONLY-AUDIT.md) serta [skrip SQL read-only berguard](./STAGE4-PRODUCTION-READONLY-AUDIT.sql). Paket tidak menjalankan koneksi. Gate tetap **BLOCKED** sampai DBA menyediakan runner, endpoint/server identity yang disetujui, dan hak baca.

Migration SQL aktual yang ditemukan di repository, berurutan berdasarkan nama:

| Migration | History produksi saat ini | Schema produksi saat ini | Tindakan rekomendasi | Risiko |
|---|---|---|---|---|
| `20261212000000_add_stage4_allocation_fields` | Tidak diverifikasi. Snapshot 2026-12-16 menyebut pending/tidak tercatat. | Tidak diverifikasi. Snapshot lama menyebut 13 efek sudah ada, dengan `backlogPcs` nullable. | **Setelah persetujuan DBA:** pertimbangkan baseline `--applied` hanya setelah transaksi read-only membuktikan semua objek dan definisi yang diharapkan. Jangan deploy SQL mentah jika kolom sudah ada. | SQL menambah kolom tanpa `IF NOT EXISTS`; deploy langsung dapat gagal pada kolom pertama yang sudah ada. Baseline tanpa kesetaraan definisi meninggalkan drift tersembunyi. Perlu backup/rollback plan. |
| `20261216090000_queue_item_no_sequence` | Tidak diverifikasi. Snapshot 2026-12-16 menyebut pending/tidak tercatat. | Tidak diverifikasi. Snapshot lama menyebut sequence belum ada, `QueueItem.no INTEGER NOT NULL` tanpa default. | **Maintenance window wajib:** jika sequence belum ada setelah audit, hentikan dan drain semua writer QueueItem, ukur ulang `MAX(no)`, lalu DBA dapat menyetujui deploy migration ini. Jangan tandai applied tanpa sequence dan seed tervalidasi. | Writer aktif dapat membuat sequence seed tertinggal dan benturan alokasi. SQL memakai `MAX(no)` saat deploy, tidak menetapkan `OWNED BY`, dan tidak membuat unique constraint pada `no`. Perlu backup/rollback plan; jangan otomatis. |
| `20261216150000_stage4_reconciliation` | Tidak diverifikasi. Snapshot 2026-12-16 menyebut pending/tidak tercatat. | Tidak diverifikasi. Snapshot lama menyebut approval fields/index sudah ada dan `backlogPcs` nullable. | **Setelah persetujuan DBA:** verifikasi tipe, nullability, default, dan definisi index. Deploy migration SQL hanya jika aman setelah perbandingan. Jangan baseline jika ada efek yang hilang. | `IF NOT EXISTS` memeriksa nama/keberadaan, bukan kesetaraan definisi. `ALTER TABLE` dapat menunggu lock eksklusif. Pembuatan index biasa dapat menahan writer. Perlu maintenance planning dan backup/rollback plan. |

**Kategori tindakan:** tidak ada tindakan produksi yang aman dijalankan sekarang. Pemeriksaan read-only hanya dapat dilanjutkan lewat runner yang disetujui, dalam transaksi `READ ONLY`, setelah identitas database/host/server cocok. Baseline history memerlukan persetujuan DBA terpisah; pembuatan sequence memerlukan maintenance window dan backup/rollback plan. Jangan jalankan `migrate resolve`, `migrate deploy`, `db push`, DDL, atau sequence operation otomatis.

### QueueItem sequence — hasil ronde ini

Status aktual, ownership, nilai berikutnya, `MAX(no)`, unique constraint, dan index tidak dapat diperiksa karena query produksi tidak dijalankan. Snapshot lama menyebut sequence belum ada dan `MAX(no)=5`; jangan gunakan angka itu untuk cutover. Migration aktual membuat `QueueItem_no_seq` dan menjalankan `setval(COALESCE(MAX(no),0)+1,false)`, tanpa `OWNED BY` atau perubahan default kolom.

Jika audit akses berikutnya membuktikan sequence belum ada: siapkan backup yang dapat dipulihkan; jadwalkan maintenance; hentikan dan drain seluruh scan, collect, release, reorder, worker, serta versi backend lama yang menulis QueueItem; baru ukur ulang `MAX(no)` dan periksa rentang integer. Terapkan SQL setelah persetujuan DBA, lalu verifikasi ownership, increment/cache/cycle, seed dan `is_called` tanpa `nextval()`, serta hak role aplikasi. Jangan membuka writer sampai semua jalur memakai allocator sequence. Jika sequence sudah ada, jangan set ulang atau menurunkan high-water mark; audit definisi, ownership, `last_value`, dan `is_called` secara read-only.

### Gate dan urutan lanjutan

1. Tunggu runner/kredensial read-only yang disetujui. Jangan mengatur atau mengganti `DATABASE_URL`.
2. Dalam transaksi read-only, periksa identitas database `wpc`, schema `public`, host/port/server, dan `transaction_read_only=on`. Hentikan jika satu nilai tidak cocok.
3. Ambil migration history/checksum dan katalog struktur; bandingkan tiga migration di atas dengan SQL aktual. Periksa tipe/default/nullability kolom, index, sequence, ownership, constraint, dan `MAX(no)`.
4. Revisi tabel tindakan berdasarkan hasil aktual. Dapatkan persetujuan DBA, backup tervalidasi, rollback plan, dan maintenance window sebelum perubahan.
5. Jalankan hanya tindakan yang disetujui. Dokumen ini bukan otorisasi eksekusi.

## Matriks migration

Preflight baca mengonfirmasi `current_database() = wpc`, `current_schema() = public` dan `transaction_read_only = on`. `_prisma_migrations`: 27 selesai dari 30 file, tanpa entri gagal atau rolled back; 27 checksum SHA-256 cocok persis. Tiga nama di bawah tidak tercatat. Dibandingkan dengan `backend/prisma/schema.prisma` dan SQL aktual:

| Migration | Efek SQL | Sudah ada di produksi? | Belum ada? | Tindakan setelah persetujuan |
|---|---|---|---|---|
| `20261212000000_add_stage4_allocation_fields` | Tambah 10 kolom menit per shift dan `overloadMinutes` (`INTEGER`, nullable, tanpa default); `backlogPcs INTEGER NOT NULL DEFAULT 0`; `hasOverload BOOLEAN NOT NULL DEFAULT false`. | Seluruh 13 kolom, tipe dan default cocok. `backlogPcs` sudah nullable, yaitu bentuk akhir dari migration ketiga dan Prisma. | Tidak ada efek akhir yang kurang. `NOT NULL` historis memang tidak ada. | Baseline via `prisma migrate resolve --applied` **hanya** setelah DBA menyetujui pengecualian nullability yang disengaja dan preflight ulang cocok. Jangan pasang `NOT NULL` sementara. SQL asli tanpa `IF NOT EXISTS` akan gagal pada `s1NormalMinutes`. |
| `20261216090000_queue_item_no_sequence` | `CREATE SEQUENCE "QueueItem_no_seq"` lalu `setval` ke `COALESCE(MAX(no), 0) + 1` dengan `is_called=false`. | `QueueItem.no INTEGER NOT NULL`, tanpa default; lima baris, maksimum 5, tidak ada duplikat saat audit. | Sequence dan seed belum ada. | Jalankan SQL asli melalui deploy setelah writer antrean dihentikan. Jangan tandai applied tanpa sequence dan seed yang benar. |
| `20261216150000_stage4_reconciliation` | Tambahkan lima kolom approval dan index jika belum ada; lepas `NOT NULL` dari `backlogPcs`. | `approvalReason`, `approvedById`, `approvedByName` = `TEXT`; `approvedAt` = `TIMESTAMP(3)`; `approvedOverload` = `BOOLEAN`; semuanya nullable, tanpa default. Index btree non-unik `WeeklyProductionPlan_approvedById_idx` valid. `backlogPcs` nullable dengan default 0. | Tidak ada efek schema yang kurang. | Biarkan Prisma menerapkan SQL idempoten setelah sequence agar history lengkap. `IF NOT EXISTS` tidak menguji definisi, jadi perbandingan tipe/index tetap wajib. `ALTER TABLE` masih bisa menunggu lock. |

Kolom menit untuk masing-masing prefix `s1` dan `s2`: `NormalMinutes`, `OvertimeMinutes`, `NormalSpareMinutes`, `OvertimeSpareMinutes`, `TotalSpareMinutes`. Tidak ada migration dalam matriks yang mengubah FK planning. Katalog mengonfirmasi empat FK planning valid, semuanya `ON DELETE RESTRICT ON UPDATE CASCADE`: `previousRevisionId` ke plan, `planId` ke plan, `partNumber` ke `ProductionPart`, dan `lineId` ke plan line. Approval tidak memiliki FK `approvedById` ke `User`, sesuai Prisma. `QueueItem` mempertahankan FK part (`RESTRICT`) dan operator (`SET NULL`). `releaseKey TEXT` dan `releasedAt TIMESTAMP(3)` nullable tanpa default; index rilis unik valid. PK, composite unique planning, index status/periode/part/tanggal, dan index parsial unik `QueueItem_kanbanId_key` valid. `QueueItem.no` tidak memiliki constraint unik global.

## Urutan, downtime, dan recovery

1. Setelah persetujuan eksplisit, siapkan backup produksi yang bisa dipulihkan, baseline hash/DDL, dan artefak aplikasi. Gunakan runner dengan kredensial terkelola. Verifikasi ulang target, daftar pending, checksum, definisi objek, dan status sequence.
2. Jadwalkan maintenance untuk writer planning dan antrean. Hentikan scan/collect, release, reorder, worker, dan instance lama; drain transaksi yang sedang berjalan. Nonaktifkan ingress penulisan sampai verifikasi selesai. Durasi belum diukur; `ALTER TABLE` rekonsiliasi dapat menunggu lock eksklusif. Tetapkan batas tunggu dan kriteria batal sebelum membuka jendela.
3. Baseline migration alokasi sesuai matriks. Ini hanya mencatat riwayat, tanpa menjalankan ulang `ADD COLUMN`. Verifikasi tepat dua pending. Jalankan deploy terotorisasi dalam urutan sequence lalu rekonsiliasi; harapkan 30/30 selesai dan checksum cocok. Jangan mengedit SQL historis atau `_prisma_migrations` manual.
4. Ambil `MAX(no)` dari seluruh antrean setelah drain. Jika masih 5, seed harus 6 dengan `is_called=false`; tabel kosong mulai dari 1. Verifikasi tanpa `nextval()`, cek batas kolom `INTEGER` dan hak sequence role aplikasi. Pastikan semua writer pembuat item memakai allocator yang sama dan tidak ada versi lama berbasis `MAX/count`; uji scan/release paralel serta retry di test DB sebelum membuka writer. Sequence mencegah benturan **alokasi baru** saat cutover; reorder bisa mengubah `no` dan nomor yang dihapus sebelum bootstrap tidak dapat direkonstruksi dari `MAX(no)`. Jangan menyatakan `no` unik global permanen.
5. Jika baseline/deploy gagal, pertahankan maintenance. Periksa log, riwayat, dan efek parsial, termasuk nilai sequence serta apakah nomor sudah terpakai. Jangan retry buta atau set ulang sequence ke nilai lebih rendah. Gunakan forward repair atau pemulihan backup/PITR setelah persetujuan; rollback aplikasi hanya ke versi kompatibel. Jika allocator versi lama tidak kompatibel, writer antrean tetap tertutup.

## ShiftConfig: kapasitas aktual di kode

| Shift aktif | Jam | Overtime DB | `operatorCount` | Hasil perkalian normal/overtime | Kapasitas yang dipakai preview |
|---|---:|---:|---:|---:|---:|
| `Shift 1` | 8 | 9 | 0 | 0 / 0 | 480 normal + 0 overtime = 480 |
| `Shift 2` | 7 | 150 | 0 | 0 / 0 | 420 normal + 0 overtime = 420 |

`getActiveShift()` menghitung `round(workHours × 60 × operatorCount)` dan `round(maxOvertimeMinutes × operatorCount)`. Nol berarti nol pada perkalian, namun kode mengganti normal nonpositif dengan kapasitas default. Overtime nol dipertahankan. Kedua shift tetap dianggap aktif karena aliasnya cocok dan masing-masing punya satu baris aktif. Dengan dua shift, cap preview yang diteruskan ke engine adalah **900 menit**, bukan bukti kapasitas operasional dan bukan asumsi ada satu operator. `active`, alias/duplikat, jam, overtime dan jumlah operator semua memengaruhi pemilihan atau perhitungan. Konfigurasi shift yang tidak ditemukan memakai default kapasitas; jangan mengesahkan angka fallback.

Kedua shift memicu `SHIFT_CONFIG_INCOMPLETE`. S1 juga memicu `SHIFT_CONFIG_MISMATCH` karena **9 vs standar Accepted 200 menit**. Jumlah operator nyata harus dikonfirmasi terpisah; audit tidak mengubah konfigurasi. Kelima cycle time masih provisional: `5220AU50=57`, `5220BA42=62`, `75110B000P=68`, `75110C000P=74`, `75114W000P=81` detik/pcs.

## Production calendar: konfigurasi belum tersimpan

Key `AppSetting.production-calendar` tidak ada. Semua field berikut belum tersimpan di produksi:

| Field | Nilai atau kebijakan yang dibutuhkan |
|---|---|
| `workdays` | `[1,2,3,4,5]` sementara; Sabtu dan Minggu non-working kecuali override yang sah. |
| `holidays` | Daftar hari libur nasional yang dikonfirmasi dan dapat diedit Admin. Jangan menganggap daftar kosong sebagai kalender resmi. |
| `collectiveLeave` | Kandidat cuti bersama yang dapat diedit Admin. Tidak otomatis menjadi libur. |
| `workingOverrides` | Daftar tanggal kerja pengecualian yang disetujui. Helper saat ini mengizinkan override akhir pekan, tetapi `holidays` tetap menang jika tanggal tercantum di keduanya. |
| `configuredAt` | Dicatat backend saat Admin menyimpan; belum ada. Timestamp ini tidak membuktikan pengesahan. |

`productionCalendar.ts` memakai fallback Senin–Sabtu tanpa libur untuk setting yang hilang. Preview alokasi harian memberi `CALENDAR_SOURCE` ketika sumber `default`. Parser dapat menamai objek parsial `configured` sambil tetap memakai fallback workdays; label itu tidak cukup untuk readiness. `weeklyPlan.ts` menghormati `workingOverrides` saat membentuk tanggal collect. Service juga meneruskannya ke core, tetapi `computePlanAllocations()` tidak meneruskannya ke `loadLevelingDays()`; override belum konsisten pada seluruh alur. Sebelum aktivasi, validasi kalender resmi tanpa fallback diam-diam dan pakai aturan tanggal kerja yang sama untuk collect dan alokasi. Bekukan operasi jika kalender hilang, tidak valid, atau belum disahkan. Bila fallback dipakai untuk preview, tampilkan sumber dan status sementara secara eksplisit.

## Hard gate backend yang diusulkan

**Temuan:** frontend `STAGE4_PERSIST_ACTIVATED=false` menutup kontrol UI. `backend/src/routes/weeklyPlan.ts` tetap menerima request Admin langsung:

- `POST /api/weekly-plan/:id/calculate?persist=1` memanggil persist sebelum menghitung `operationalReady`; overwrite berlaku bersama persist. Tidak ada guard keputusan bisnis.
- `POST /api/weekly-plan/:id/approve` mengecek draft, master data dan blocker shift/kalender. Konfigurasi saat audit akan memblokir approval, tetapi bila konfigurasi teknis valid, A-02/A-06/A-08 pending bukan alasan tolak.
- `POST /api/weekly-plan/:id/release` mensyaratkan plan approved dan memakai lock/idempotensi, tetapi tidak mengecek ulang readiness atau keputusan pending. Saat audit tabel plan kosong; jalur ini tetap terbuka untuk plan approved bila ada.

**Usulan untuk ronde terpisah:** satu evaluasi readiness server-side yang bersifat fail-closed. Aktivasi eksplisit server default `false`; izin mutasi memerlukan flag aktif **dan** keputusan A-02/A-06/A-08 yang disahkan, cycle time non-provisional, kalender yang valid dan disahkan, shift yang lengkap/konsisten, rencana yang memenuhi syarat, dan schema/sequence terverifikasi. Missing/unknown berarti blokir. Gunakan keputusan yang tersimpan di sumber otoritatif, tanpa menerima flag atau keputusan dari request. A-02/A-06/A-08 tetap pending dan buffer 4 jam belum diterapkan.

Panggil guard bersama pada boundary service `persistProductionAllocation`, `approveWeeklyPlan`, dan `releasePlanToQueue`, sebelum mutasi dengan snapshot konfigurasi yang konsisten dengan transaksi. Release mengecek readiness terkini meski plan approved sebelumnya. Route petakan kegagalan terstruktur, misalnya HTTP `409` dengan `code: STAGE4_OPERATION_BLOCKED` dan daftar blocker; RBAC Admin tetap berlaku. Preview tanpa persist tetap tersedia, memakai evaluator yang sama untuk `operationalReady`. Evaluasi blocker global di luar array alokasi agar rencana kosong tidak lolos karena `.some()` pada array kosong.

**Bukti yang diperlukan sebelum aktivasi:** request Admin langsung untuk persist, overwrite, approval, release dan retry ketika gate tertutup ditolak tanpa perubahan plan/day, QueueItem, sequence atau audit sukses. Uji flag aktif dengan masing-masing keputusan masih pending; uji plan yang sudah approved saat konfigurasi berubah; uji kalender hilang/parsial, weekend dan override, shift operator nol, cycle time provisional, dan plan tanpa alokasi. Jalur sukses hanya setelah semua kondisi valid di test. Jalankan regresi serial Stage 4 serta scan/printing sesuai runbook. Persetujuan migrasi schema dan persetujuan aktivasi tetap terpisah.

**Status ronde ini:** PostgreSQL hanya dibaca. Tidak ada deploy, resolve, DDL/DML, migration baru, perubahan aplikasi/konfigurasi, commit, atau push. Rencana menunggu persetujuan eksplisit sebelum eksekusi produksi.
