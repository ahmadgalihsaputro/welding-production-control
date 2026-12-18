# Stage 4 — Regresi PostgreSQL Approval & Release

**Status: lulus.** Pada 2026-12-17, `backend/package.json` diperbaiki agar `test:db:preflight` memakai preload Node yang sama dengan `test:db`: `--import=tsx --import=./tests/helpers/bootstrap.ts`. Bootstrap yang ada memasang datasource Prisma sebelum entry point preflight memuat guard; `testDbGuard.ts` lalu mengimpor Prisma Client dengan `datasourceUrl` tervalidasi. Dengan `WPC_TEST_DB=1` dan URL test eksplisit, preflight menghasilkan `current_database()=wpc_test_20261212` (host `localhost`, port `5432`). DB suite serial lulus 258/258, 0 gagal, 0 dilewati. Tidak ada migration atau DDL dijalankan.

## Production Calendar PostgreSQL HTTP Integration (2026-12-17)

- Test baru: `backend/tests/db/productionCalendarRoutes.test.ts`.
- Preflight fresh PASS: `current_database()=wpc_test_20261212`.
- Serial focused DB run (`productionCalendarRoutes.test.ts` + `weeklyPlan.test.ts`): **16/16 PASS**, 0 FAIL, 0 SKIP. Ini bukan full DB suite.
- Menggunakan server HTTP aplikasi, autentikasi dari user test, Prisma Client terisolasi, dan PostgreSQL langsung.
- Membuktikan GET tanpa row memberi default Senin–Jumat tanpa auto-write; operator PUT mendapat `403`; Admin PUT menyimpan kalender; GET membacanya kembali; row `AppSetting` langsung memuat `workdays`, `holidays`, `collectiveLeave`, dan `workingOverrides`.
- Hook cleanup memulihkan row `production-calendar` sebelumnya atau menghapus hanya key tersebut jika sebelumnya tidak ada. User test dibersihkan hanya melalui ID yang dibuat test.
- Kalender/readiness unit tests: **20/20 PASS**. Backend typecheck: PASS. Full DB suite tidak diulang.

## Full PostgreSQL Regression After Calendar Test (2026-12-17)

- Preflight fresh PASS: `current_database()=wpc_test_20261212`, host `localhost`, port `5432`; test-only bootstrap and guard loaded before Prisma.
- `npm run test:db`: **259/259 PASS**, 0 FAIL, 0 SKIP, concurrency 1. `productionCalendarRoutes.test.ts` ran and passed.
- Backend `npm run test`: **311/311 PASS**. Backend `npm run typecheck`: PASS.
- Read-only post-suite check confirmed database identity and zero users matching `CALENDAR-HTTP-`; the `production-calendar` setting row remains present.
- Calendar test cleanup snapshots the prior row's JSON and timestamp, restores it via exact-key upsert, or deletes only that key if no row existed. This run did not independently record the pre-run row value, so exact value restoration is supported by the passing cleanup path, not an external before/after comparison.
- No migration, DDL, manual cleanup, production access, commit, or push. Frontend tests/build were not rerun because no frontend files changed.

## Hasil skenario

| Kelompok | Pemeriksaan | Hasil ronde ini |
|---|---|---|
| Hard gate | Admin persist, overwrite, approve, release saat gate tertutup; non-Admin `403`; preview tersedia | DB suite lulus; unit tests juga mencakup hard gate. |
| Approval | Overload dengan alasan valid; alasan di bawah 10 karakter; audit log; backlog utuh; tidak otomatis membuat QueueItem; approval ganda | Lulus dalam Approval & Release HTTP integration. |
| Blocker approval | Cycle time hilang; ShiftConfig tidak lengkap atau mismatch; ProductionCalendar tidak valid | Lulus pada approval tests dan unit readiness/calendar tests. |
| Release | Kuantitas `plannedQtyPcs`; backlog tidak masuk antrean dan tetap tersimpan; routing Master Data; pemisahan part, tanggal, dan shift; `releaseKey` unik per hari | Lulus dalam Approval & Release HTTP integration. |
| Integritas transaksi | Replay key sama; key berbeda ditolak sesuai A-09; dua request bersamaan; rollback tanpa data parsial | Skenario yang tersedia lulus; suite mencakup replay, concurrency, dan rollback. |
| Antrean dan stok | Nomor QueueItem unik dan monoton; retry tidak menduplikasi transaksi, Store In, Store Out, atau LedgerEntry | Lulus pada test antrean/stok yang termasuk dalam 258 test. |
| Invarian kuantitas | `plannedQtyPcs = S1 + S2`; `allocated + backlog = demand`; jumlah pcs seluruh QueueItem rilis sama dengan total `plannedQtyPcs` untuk hari yang berhasil dirilis. Hitung jumlah record terpisah karena satu QueueItem dapat memuat beberapa pcs. | Approval/release tests mencakup planned quantity dan backlog; kalkulasi/invarian juga diuji di unit tests. |
| Regresi penuh | Approval/Release HTTP, Persistence HTTP, queue numbering, full DB suite serial, backend/frontend unit dan typecheck, frontend build | Lulus: DB 258/258; backend unit 311/311; frontend 268/268; typecheck/build semua lulus. |
| Audit pascates | Data parsial, fixture tersisa, perubahan stok, dan state sequence | Cleanup terkelola test berjalan. Audit terpisah pascates tidak dilakukan. |

## Syarat melanjutkan

Preflight dan DB suite selesai pada database test terisolasi. Schema/migration tidak diaudit pada ronde ini; jangan jalankan migration atau DDL.

Bootstrap isolation memakai datasource test eksplisit dan cleanup terbatas pada fixture run. Lihat [laporan safety harness](./STAGE4-TEST-HARNESS-SAFETY-REPORT.md). Perbaikan ronde ini hanya menyamakan preload preflight dengan DB suite.

`STAGE4_PERSIST_ACTIVATED` tetap `false`. Tidak ada perubahan kalender/ShiftConfig produksi, migration, `.env`, atau konfigurasi `DATABASE_URL` di luar proses test. Tidak ada commit atau push.
