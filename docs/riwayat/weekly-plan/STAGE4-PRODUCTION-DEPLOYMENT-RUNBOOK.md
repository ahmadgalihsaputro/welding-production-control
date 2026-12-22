# Stage 4 — Runbook Migrasi Produksi

Audit: 2026-12-16. Basis `9ffe2ed`, workspace aktual `00222d3` beserta perubahan lokal.

**Status: NO-GO untuk `migrate deploy` langsung; NO-GO operasional.** Tiga migration belum tercatat, tetapi kolom alokasi dan approval sudah ada. Deploy langsung akan mencoba menambah ulang kolom alokasi. Langkah pelaksanaan di bawah memerlukan persetujuan eksplisit; ronde ini hanya menjalankan audit read-only.

## 1. Kondisi database dan riwayat

Identitas terverifikasi dengan `current_database()`, `current_schema()` dan `transaction_read_only=on`: `wpc/public` dan `wpc_test_20261212/public`, PostgreSQL 18.7. Status migration diambil dari `_prisma_migrations`. Kedua database tidak memiliki entri gagal atau rolled back. SHA-256 file cocok persis dengan 27 checksum produksi dan 30 checksum test. Seluruh 27 migration bersama sama; tidak ada migration tambahan di luar empat berkas Stage 3/4 yang diperiksa.

| Objek | Produksi `wpc` | Test `wpc_test_20261212` |
|---|---|---|
| Riwayat vs 30 direktori repo | 27 tercatat; terakhir `20261211042903_add_weekly_production_plan` | 30 tercatat; terakhir `20261216150000_stage4_reconciliation` |
| `WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay` | Ada; masing-masing 0 baris | Sama |
| Alokasi Stage 4 | `hasOverload BOOLEAN NOT NULL DEFAULT false`; 10 kolom menit per shift dan `overloadMinutes` nullable tanpa default | Sama |
| `backlogPcs` | `INTEGER` nullable, default `0` | Sama; cocok dengan `Int? @default(0)` |
| Approval | `approvalReason`, `approvedById`, `approvedByName` bertipe `TEXT`; `approvedAt TIMESTAMP(3)`; `approvedOverload BOOLEAN`. Semua nullable tanpa default | Sama |
| Index approval dan relasi User | Index btree non-unik `WeeklyProductionPlan_approvedById_idx`, tanpa FK approval ke `User`; `approvedById` scalar sesuai Prisma | Sama |
| Rilis per hari | `releaseKey TEXT` nullable dengan index unik valid `WeeklyProductionPlanDay_releaseKey_key`; `releasedAt TIMESTAMP(3)` nullable; keduanya tanpa default | Sama |
| Penomoran antrean | `QueueItem.no INTEGER NOT NULL`, tanpa default atau index unik global; sequence belum ada. Ada 5 item, `MAX(no)=5`, tanpa duplikat `no` saat audit | Tipe dan constraint sama. Sequence bigint, increment 1, cache 1, `NO CYCLE`; 0 item |

Keempat FK planning valid: `previousRevisionId` ke plan induk, `planId` ke plan, `partNumber` ke `ProductionPart`, `lineId` ke plan line. Semuanya `ON DELETE RESTRICT ON UPDATE CASCADE`. Index revisi, status, periode, part, tanggal dan composite key cocok antara kedua database. FK `QueueItem` ke part serta operator tetap valid; indeks parsial unik `kanbanId` tetap ada.

Perbandingan katalog `public` tidak menemukan perbedaan definisi tabel, kolom, index, constraint atau enum. Perbandingan `pg_dump --schema-only --no-owner --no-privileges` juga menunjukkan perbedaan urutan fisik beberapa kolom Stage 4 dan komentar schema `public` pada test. Sequence adalah perbedaan struktural yang relevan; ACL/ownership tidak dibandingkan. DDL offline dari `schema.prisma` cocok untuk field dan constraint Stage 4. Sequence dikelola oleh SQL migration dan diverifikasi lewat katalog secara terpisah. Riwayat tidak menjelaskan bagaimana DDL produksi yang belum tercatat terbentuk; audit ini tidak menyimpulkan asalnya.

## 2. Pending dan evaluasi keamanan

1. **`20261212000000_add_stage4_allocation_fields`** — SQL berisi `ALTER TABLE ... ADD COLUMN` tanpa `IF NOT EXISTS`: lima kolom `s1*Minutes`, lima `s2*Minutes`, `overloadMinutes` dan `backlogPcs INTEGER NOT NULL DEFAULT 0` pada plan day; `hasOverload BOOLEAN NOT NULL DEFAULT false` pada plan. Pada baseline bersih perubahan ini additive: baris lama mendapat `0`/`false` untuk dua default, sisanya `NULL`. `ALTER TABLE` perlu `ACCESS EXCLUSIVE` dan dapat menunggu transaksi lama. Pada produksi sekarang statement pertama akan gagal karena `s1NormalMinutes` sudah ada. Verifikasi semua 13 kolom dan default sebelum baseline riwayat; satu perbedaan dari hasil SQL lama, yaitu `backlogPcs` sudah nullable, merupakan hasil akhir yang diminta migration rekonsiliasi. Jika struktur berubah atau tidak cocok, hentikan dan tinjau lagi; jangan balikkan nullability atau menandai applied berdasarkan nama kolom saja.
2. **`20261216090000_queue_item_no_sequence`** — additive, tanpa perubahan baris `QueueItem`:

   ```sql
   CREATE SEQUENCE "QueueItem_no_seq";
   SELECT setval('"QueueItem_no_seq"', COALESCE((SELECT MAX("no") FROM "QueueItem"), 0) + 1, false);
   ```

   `MAX` membaca tabel; perhitungan tidak menahan writer hingga cutover. Hentikan semua writer antrean, termasuk scan, collect, release, reorder, worker dan versi backend lama. Ukur ulang `MAX(no)` saat writer sudah berhenti. `setval(..., false)` membuat alokasi pertama memakai angka yang diset: **6 jika maksimum masih 5**; **1** bila tabel kosong. Ini mencegah bentrok dengan nomor yang masih tersimpan saat cutover; nomor lama yang sudah dihapus sebelum sequence tidak bisa disimpulkan dari `MAX(no)`. Verifikasi sequence dan `is_called=false` tanpa memanggil `nextval()`; cek juga batas `INTEGER` pada `QueueItem.no` dan hak `USAGE` role aplikasi. Bila gagal setelah sequence tercipta, jangan deploy ulang buta: cek objek, nilai seed, dan riwayat pemakaian sebelum DBA menentukan perbaikan.
3. **`20261216150000_stage4_reconciliation`** — `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` untuk lima kolom approval seperti tabel di atas, `CREATE INDEX IF NOT EXISTS "WeeklyProductionPlan_approvedById_idx"` pada `approvedById`, lalu `ALTER TABLE "WeeklyProductionPlanDay" ALTER COLUMN "backlogPcs" DROP NOT NULL`. Additive/relaksasi constraint; tidak menghapus baris, kolom, default, index rilis, atau sequence. Kolom dan index produksi sudah sesuai; `IF NOT EXISTS` hanya memeriksa keberadaan, bukan definisi. `ALTER TABLE` tetap dapat memerlukan `ACCESS EXCLUSIVE`; pembuatan index non-concurrent jika index ternyata belum ada dapat menahan writer. Verifikasi tipe, default, nullability, definisi index dan riwayat. Jika gagal, bandingkan efek parsial dengan tiap statement sebelum DBA memilih forward repair dan resolve/retry.

## 3. Preflight dan backup — untuk jendela yang disetujui

1. Dapatkan persetujuan terpisah untuk baseline riwayat dan deploy schema. Pilih satu operator/runner dan jendela maintenance. Catat artefak aplikasi saat ini, versi target, dan checksum 30 file SQL.
2. Gunakan runner dengan datasource Prisma produksi yang sudah disediakan lewat secret manager. Jangan cetak URL atau edit `.env`. Verifikasi koneksi runner yang sama: `current_database()='wpc'`, `current_schema()='public'`, host/port sesuai target, dan identitas role cocok. Jangan ganti koneksi di tengah proses.
3. Cocokkan lagi status `prisma migrate status --schema prisma/schema.prisma` dari `backend/` dengan katalog: tepat tiga pending di atas, checksum cocok, tidak ada kegagalan. Verifikasi ulang definisi objek dan bahwa sequence belum ada. Hentikan jika hasil berbeda.
4. Siapkan backup lengkap `wpc` (contoh format custom `pg_dump -Fc` lewat kredensial terkelola), termasuk `_prisma_migrations`; rekam titik pemulihan dan prosedur restore. Validasi arsip melalui `pg_restore --list` dan bukti uji restore yang disetujui. Jangan gunakan satu-satunya `wpc_test_20261212` sebagai target restore. Sepakati RPO/RTO sebelum lanjut.
5. Masuk mode maintenance dan kosongkan transaksi aktif/writer terkait planning serta antrean. Pastikan tidak ada instance versi lama yang bisa menulis. Ambil baseline hitungan baris, `MAX(no)`, constraint/index, dan status migration lagi setelah quiesce.

## 4. Urutan pelaksanaan — belum dijalankan

1. Baseline `20261212000000_add_stage4_allocation_fields` hanya setelah DBA menyetujui perbandingan semua efek SQL dan mencatat bahwa nullable `backlogPcs` sudah mendahului rekonsiliasi. Gunakan **Prisma** `migrate resolve --applied 20261212000000_add_stage4_allocation_fields --schema prisma/schema.prisma`. Perintah ini menulis riwayat; jangan mengedit `_prisma_migrations` secara manual atau mengubah file historis. Periksa hasilnya: dua pending tersisa.
2. Jalankan `prisma migrate deploy --schema prisma/schema.prisma` sekali dari runner yang telah diverifikasi. Urutan yang diharapkan: sequence, lalu rekonsiliasi. Tahan writer selama kedua langkah dan verifikasi. Jangan rerun otomatis jika CLI gagal; lanjut ke recovery.
3. Pertahankan gate tertutup. Jika backend baru ikut dirilis, naikkan versi hanya setelah sequence dan hak akses terverifikasi. Jangan mengandalkan fallback `MAX(no)+1`: query `nextval` yang gagal dapat membuat transaksi PostgreSQL sudah aborted sebelum fallback berjalan.

## 5. Verifikasi pascamigrasi dan regresi

- `prisma migrate status` harus melaporkan up to date; `_prisma_migrations` harus 30/30, checksum cocok, tanpa migration gagal aktif. Bandingkan schema Prisma dengan produksi melalui koneksi read-only; harapkan diff kosong untuk objek yang dimodelkan. Periksa juga sequence, index parsial dan FK di katalog.
- Cocokkan hitungan baris dan `MAX(no)` dengan baseline maintenance. Baca `last_value`/`is_called` dari `public."QueueItem_no_seq"` sebelum writer aktif; harapkan seed `MAX(no)+1`, `is_called=false`. Setelah writer dibuka, pantau alokasi antrean normal dan error scanner/print; jangan membuat item uji di produksi.
- Jalankan regresi calon rilis di `wpc_test_20261212` dengan `WPC_TEST_DB=1`, `WPC_TEST_DATABASE_URL` loopback, preflight nama database tepat, dan `--test-concurrency=1`. Dari `backend/`: `npx tsx --test --test-concurrency=1 tests/unit/*.test.ts`, `npx tsx --test --test-concurrency=1 tests/db/*.test.ts`, dan `npx tsc --noEmit -p tsconfig.json`. Dari `frontend/`: `npm test`, `npm run typecheck`, `npm run build`. Bukti harus mencakup approval/release, persistence HTTP/service, cycle time, retry, scan/release paralel, printing dan gate UI. Pastikan test body berjalan dan hook fixture selesai.
- Baseline historis dari [laporan rekonsiliasi](./STAGE4-MIGRATION-RECONCILIATION-REPORT.md): DB 258/258 serial, Approval/Release 21/21, Persistence HTTP 10/10 dan service 5/5, numbering 12/12, cycle time 2/2, unit 280/280, frontend 268/268, typecheck/build lulus. Suite tulis tidak diulang dalam audit ini.

## 6. Recovery dan rollback

- Jika preflight gagal, jangan jalankan resolve/deploy. Jika migration gagal, pertahankan maintenance, simpan error dan log, lalu periksa `_prisma_migrations`, lock, dan efek parsial. SQL migration ini tidak membungkus semua statement dengan `BEGIN`/`COMMIT` eksplisit; jangan asumsikan seluruh batch otomatis rollback.
- Jika belum ada perubahan parsial, DBA dapat menyetujui `prisma migrate resolve --rolled-back` untuk migration **gagal**, lalu retry setelah sebab diperbaiki. Jika ada efek parsial, utamakan perbaikan maju yang ditinjau. Mark applied hanya setelah seluruh efek dicocokkan dan disetujui. Jangan jalankan ulang `setval` untuk menurunkan high-water mark sequence.
- Jika aplikasi gagal setelah schema lolos, kembalikan artefak aplikasi yang terbukti kompatibel dan biarkan schema additive tetap ada. Pertahankan writer antrean tertutup jika versi sebelumnya tidak memakai allocator sequence; cek high-water mark sebelum cutover berikutnya. Jika pemulihan database diperlukan, DBA menggunakan backup/PITR setelah persetujuan, memeriksa potensi kehilangan transaksi, dan menjaga state sequence dari backup/WAL. Jangan mereset sequence hanya ke `MAX(no)` karena nomor yang telah dikeluarkan bisa lebih tinggi.

## 7. Kesiapan konfigurasi dan aktivasi

| Pemeriksaan | Observasi dan keputusan |
|---|---|
| Cycle time (detik/pcs) | Kelima part Assy aktif cocok: `5220AU50=57`, `5220BA42=62`, `75110B000P=68`, `75110C000P=74`, `75114W000P=81`. Status tetap **provisional**. |
| S1 | Aktif, 8 jam, overtime **9 menit** vs standar **Accepted 200 menit**: blocker `SHIFT_CONFIG_MISMATCH`. `operatorCount=0`: blocker `SHIFT_CONFIG_INCOMPLETE`. |
| S2 | Aktif, 7 jam, overtime 150 menit, `operatorCount=0`: blocker `SHIFT_CONFIG_INCOMPLETE`. |
| Kalender produksi | `AppSetting` key `production-calendar` belum ada. Kode memakai fallback Senin–Sabtu tanpa libur (`CALENDAR_SOURCE`); berbeda dari arahan sementara Senin–Jumat. Konfigurasi yang diinginkan tetap `[1,2,3,4,5]`, libur nasional dapat diedit Admin, dan cuti bersama hanya kandidat sampai dikonfirmasi. |
| Keputusan bisnis | A-02 (buffer 4 jam), A-06, A-08 tetap pending. Buffer 4 jam belum diterapkan. |

Dengan konfigurasi saat ini preview yang mengeluarkan alokasi harian akan memuat warning shift/kalender dan `operationalReady=false`. Gate `STAGE4_PERSIST_ACTIVATED = false` di `WeeklyPlanDetailPage.tsx` menahan Save/Overwrite/Approval/Release. Gate ini berada di UI; backend membatasi endpoint mutasi dengan role Admin, bukan dengan konstanta UI. `operationalReady` saat ini menghitung warning harian dan data yang hilang; status provisional dan keputusan bisnis pending bukan input eksplisit. Respons tanpa alokasi harian juga tidak bisa diandalkan untuk membuktikan readiness.

Aktivasi hanya setelah schema terverifikasi, blocker shift dan kalender ditutup lewat otorisasi terpisah, cycle time disahkan, serta A-02/A-06/A-08 diputuskan. Sebelum membuka gate, buktikan backend menolak mutasi ketika fitur tertutup dan menjaga `operationalReady=false` untuk konfigurasi belum sah, termasuk rencana tanpa alokasi. Verifikasi UI dan API di test, dokumentasikan persetujuan go-live terpisah, lalu aktifkan dengan pemantauan. Migrasi schema tidak mengaktifkan fitur.

**Jejak audit:** hanya transaksi read-only dan perbandingan schema. Tidak ada deploy, resolve, perubahan data/konfigurasi, perubahan `.env`/`DATABASE_URL`, commit, atau push.
