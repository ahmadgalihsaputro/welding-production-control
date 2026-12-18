# Stage 4 — Isolasi Harness PostgreSQL dan Cleanup Fixture

**Status: pemeriksaan offline lulus; PostgreSQL belum diuji ulang.** Ronde ini hanya menjalankan unit test, typecheck, dan audit source. Tidak ada query PostgreSQL, integration test DB, listener berbasis database, migration, cleanup aktual, atau perubahan activation gate.

## Isolasi proses

- Guard lama menulis `process.env.DATABASE_URL`, sementara `stage2Server` dan beberapa suite mengimpor aplikasi atau Prisma secara statis. Prisma 5 juga memeriksa `.env` saat memuat client yang dihasilkan, meski URL diberikan secara eksplisit.
- Guard kini membaca target hanya dari `WPC_TEST_DATABASE_URL`. Guard mensyaratkan `WPC_TEST_DB=1`, protokol PostgreSQL, hostname loopback, nama `wpc_test_*`, dan parameter koneksi yang diizinkan. Opsi seperti `host` override, schema selain `public`, dan parameter duplikat ditolak sebelum probe. URL tidak dicetak.
- `testDbIsolation.ts` memasang hook **di proses test saja** sebelum import runtime. Hook menyediakan konfigurasi test dan datasource explicit, serta menonaktifkan pencarian `.env` pada client Prisma 5 di memori. Layout client yang tidak dikenali atau marker isolasi yang hilang menghentikan guard. File Prisma hasil generate dan konfigurasi aplikasi tidak diedit. Tidak ada assignment ke `DATABASE_URL` di parent maupun di proses test.
- Setelah validasi URL, probe harus mendapatkan `current_database()` yang sama persis. Server Stage 2 dan Collect Plan kini lewat `startTestServer`; singleton yang dipakai aplikasi diperiksa lagi sebelum listener loopback dibuka. Simulasi persetujuan Stage 4 tetap hanya dipasang setelah preflight dalam proses test. `test:db` berjalan serial dengan isolasi proses default Node per file.

## Audit dan cleanup

| Lingkup | Temuan | Perbaikan |
|---|---|---|
| Weekly Plan CRUD, Stage 4 Persistence service/HTTP | Penghapusan seluruh plan/day/line; part dan user tetap; setup ulang menghapus prefix lama. | Catat ID plan hasil create dan ID user fixture. Gunakan prefix acak per suite. Hapus day, line, lalu plan dengan ID tercatat; revisi terbaru dihapus lebih dahulu. Jika setup gagal tanpa ID, tidak ada delete planning. |
| Stage 4 Approval/Release dan queue numbering | Prefix tetap dan pencarian part untuk menghapus sisa run sebelumnya. | Prefix acak untuk Master Data, StockItem, pengguna atau antrean sesuai suite; cleanup plan berdasarkan ID. Audit log memakai nomor plan milik run atau prefix nomor plan fixture. Penghapusan QueueItem dalam skenario penomoran memakai ID item yang dikembalikan saat create. |
| Cycle time dan Stage 2 | Cycle time memakai nomor Master Data sungguhan; Stage 2 memakai prefix part/user bersama lintas run. | Gunakan identitas fixture baru untuk setiap run. Tidak ada pre-clean data dari run lama. |
| Shift dan kalender | Upsert permanen, termasuk test yang menghapus `production-calendar` lama. | Snapshot dan pulihkan konfigurasi lama. Entri baru dibersihkan berdasarkan ID atau key dan timestamp yang dicatat setelah create. Dua baris shift lama dipulihkan, tidak dihapus. Kalender invalid diuji dengan nilai sementara, tanpa menghapus baris lama. |
| Collect Store Out, Collect Plan, Scan Collect/Part Number | Sudah memakai part/lokasi acak dan ID user fixture; beberapa suite juga menanam ShiftConfig tanpa restore. | Pertahankan cleanup relasional berdasarkan fixture. Satukan setup dan restore shift; Collect Plan pakai preflight server bersama. |
| Suite DB lain | Campuran mock, pemeriksaan source, dan pengujian read-only/validasi input. | Audit semua pemanggilan delete Prisma dan raw cleanup. Tidak ada penghapusan tanpa filter, reset, atau truncate pada suite/helper. |

Fixture Approval/Release menggunakan alias aktual `Shift 1`/`S1` dan `Shift 2`/`S2`, dengan `operatorCount=1` dan overtime S1/S2 **200/150 menit**. Kalender test Senin–Jumat. Overload fixture memakai 1.200 pcs untuk dua hari dengan cycle time 300 detik/pcs: **3.000 menit/hari** dibanding kapasitas gabungan **1.250 menit/hari**. Part fixture punya StockItem sendiri. Konfigurasi ini belum dikonfirmasi lewat PostgreSQL.

## Verifikasi offline

| Pemeriksaan | Hasil |
|---|---|
| `npm test` | **305/305 lulus**; mencakup validator URL, preflight mock, transformasi bootstrap tanpa dotenv, cleanup mock, restore shift, dan audit AST cleanup |
| `npm run typecheck` | Lulus |
| Typecheck terpisah untuk helper dan unit test safety | Lulus |
| PostgreSQL integration, preflight koneksi, dan audit pascates | Tidak dijalankan |

Mock membuktikan bahwa target tidak cocok tidak memanggil listener, persiapan tidak mengganti environment, prefix run lain dan ID kosong ditolak, setup tanpa ID tidak mengirim query hapus, dan cleanup planning memakai urutan child–parent serta ID yang tercatat. Audit source memeriksa filter pada setiap `delete`/`deleteMany` dan menolak raw cleanup DDL/DML di `tests/db` dan `tests/helpers`.

## File

- Runner dan isolasi: `backend/package.json`, `tests/helpers/{testDbGuard,testDbUrl,testDbIsolation,printTestDb,testServer,stage2Server}.ts` di `backend/`.
- Kepemilikan dan setup fixture: `backend/tests/helpers/{fixtureScope,planningFixtures,stage2Fixtures}.ts`; helper `shiftFixtures.ts` digantikan oleh `planningFixtures.ts`.
- Suite DB yang disesuaikan di `backend/tests/db/`: `weeklyPlan`, `stage4Persist`, `stage4PersistHttp`, `stage4ApprovalReleaseHttp`, `queueNumbering`, `verifyCycleTimes`, `stockAdjustmentHttp`, `stockAdjustmentConcurrency`, `collectPlanRoute`, `collectStoreOut`, `scan`, `scanCollect`, `scanPartNumberQueue`, `scanProcess`, `scanRateLimit`, `backupScheduler`, `devicePairingValidation`, dan `deviceRegistration` (`.test.ts`).
- Bukti offline: `backend/tests/unit/dbHarnessSafety.test.ts`. Status diperbarui di `STAGE4-POSTGRESQL-APPROVAL-RELEASE-REPORT.md`, `PROGRESS.md`, dan `NEXT-STEP.md`.

## Menjalankan ulang, pada ronde terpisah

Gunakan Node 24, sediakan `WPC_TEST_DB=1` dan `WPC_TEST_DATABASE_URL` loopback yang mengarah tepat ke `wpc_test_20261212`. Dari `backend/`, jalankan `npm run test:db:preflight` setelah koneksi diotorisasi, lalu audit schema dan migration secara read-only. Jika identitas dan schema sesuai, jalankan `npm run test:db` dengan isolasi proses bawaan dan tanpa runner lain yang menulis konfigurasi test secara bersamaan. Jangan set `DATABASE_URL` atau activation flag. Hasil offline ini belum membuktikan wiring Prisma, transaksi, atau cleanup pada PostgreSQL asli.
