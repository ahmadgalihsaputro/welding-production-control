# Stage 4 — Verifikasi Integrasi Terkendali (Frontend, Backend, Persistence)

Tanggal: 2026-12-15
Commit acuan: `eb49ed7` (lokal, tanpa push)
Database test: `wpc_test_20261212` (loopback `127.0.0.1:5432`)
Sifat: verifikasi; tanpa commit, tanpa push, tanpa migration, tanpa perubahan data permanen.

## 1. Ringkasan

| Area | Hasil |
|---|---|
| Preflight environment + `current_database()` | **Lulus** |
| Schema Stage 4 di database test | **Lengkap** (19/19 kolom, 2 migration `finished`) |
| `stage4Persist.test.ts` serial | **5/5 lulus**, 0 fail, 1,2 dtk |
| Audit setelah test | Bersih; 0 baris residue; `ShiftConfig` 2 baris fixture |
| Gate aktivasi UI | **Tetap tertutup** (`STAGE4_PERSIST_ACTIVATED = false`) |
| Database produksi `wpc` | **Tidak disentuh** |
| Migration dijalankan | **Tidak** |
| Commit/push | **Tidak** |

## 2. Preflight

Keberadaan env diperiksa tanpa menampilkan nilai:

- `WPC_TEST_DB` ada.
- `WPC_TEST_DATABASE_URL` ada.

Keluaran preflight:

```text
[preflight] WPC_TEST_DB=1
[preflight] database=wpc_test_20261212
[preflight] host=127.0.0.1 port=5432
[preflight] credential: tidak ditampilkan
[preflight] guard: OK, current_database() cocok
```

`current_database()` tepat `wpc_test_20261212`, host loopback. `.env` tidak dibaca,
`DATABASE_URL` proses tidak diubah.

## 3. Schema database test (read-only)

Query `information_schema.columns` dan `_prisma_migrations`; tidak ada DDL.

Kolom Stage 4 yang ada (19):

- `WeeklyProductionPlan`: `hasOverload`.
- `WeeklyProductionPlanDay`: `productionDate`, `targetShift`, `plannedQtyPcs`,
  `allocationStatus`, `s1NormalMinutes`, `s1OvertimeMinutes`,
  `s1NormalSpareMinutes`, `s1OvertimeSpareMinutes`, `s1TotalSpareMinutes`,
  `s2NormalMinutes`, `s2OvertimeMinutes`, `s2NormalSpareMinutes`,
  `s2OvertimeSpareMinutes`, `s2TotalSpareMinutes`, `overloadMinutes`,
  `backlogPcs`, `releaseKey`, `releasedAt`.

Migration:

| Migration | `finished_at` |
|---|---|
| `20261211042903_add_weekly_production_plan` | selesai |
| `20261212000000_add_stage4_allocation_fields` | selesai |

Schema cocok dengan `schema.prisma` dan migration repo.

## 4. Integration test

Perintah:

```powershell
npx tsx --test --test-concurrency=1 --test-timeout=120000 tests/db/stage4Persist.test.ts
```

Hasil:

```text
✔ transaction rollback: failed day update leaves all days untouched (195.5514ms)
✔ calculate + persist + re-read: mapping, pcs and minutes consistent (83.0643ms)
✔ duplicate persist rejected without overwrite, allowed with overwrite (62.3222ms)
✔ missing cycleTime: day persisted as MASTER_DATA_MISSING, no invented minutes (22.4287ms)
✔ invalid plan status: calculation rejected for non-draft plan (14.4379ms)
tests 5, pass 5, fail 0, duration_ms 1218.8059
```

Cakupan yang terbukti:

- **Calculate + persist + read-back:** dua hari, `daysUpdated = 2`, baris hari
  dibaca ulang dari database.
- **Konservasi pcs:** `plannedQtyPcs + backlogPcs = customerCollectQty` per hari;
  total dua hari = `COLLECT_QTY * 2`.
- **Backlog:** nilai backlog tersimpan dan ikut konservasi.
- **Konservasi menit:** `s1 + s2 + backlog * cycle/60` mendekati total menit;
  spare + terpakai = kapasitas shift (680 dan 570).
- **Rollback transaksi:** kegagalan di tengah transaksi tidak meninggalkan
  perubahan pada hari lain.
- **Duplicate persist:** persist kedua ditolak `DuplicateAllocationError`.
- **Overwrite:** `{ overwrite: true }` sukses, tidak membuat baris duplikat.
- **Master data hilang:** `cycleTime` null → `MASTER_DATA_MISSING`, tanpa menit
  karangan.
- **Status non-draft:** kalkulasi ditolak untuk plan `approved`.

Catatan cakupan:

- Identitas `plannedQtyPcs = s1Pcs + s2Pcs` diuji di suite unit
  (`productionPlanningCore.test.ts`, bagian dari 280/280), bukan di file DB ini.
- **HTTP 409 dan alur persist lewat route sekarang diuji end-to-end** di
  `backend/tests/db/stage4PersistHttp.test.ts` (lihat
  `STAGE4-HTTP-E2E-VERIFICATION.md`): duplicate persist diterima sebagai HTTP
  409 dari request route sebenarnya, overwrite via route, RBAC 403, plan
  non-draft 400, read-back via `GET /:id`, dan rollback tanpa data parsial.

## 5. Audit database setelah test

Read-only, database `wpc_test_20261212`:

| Tabel / filter | Baris |
|---|---|
| `WeeklyProductionPlan` | 0 |
| `WeeklyProductionPlanLine` | 0 |
| `WeeklyProductionPlanDay` | 0 |
| `WeeklyProductionPlanDay` dengan `allocationStatus` terisi | 0 |
| `ProductionPart` partNumber `52220ST4%` | 0 |
| `StockItem` partNumber `52220ST4%` | 0 |
| `ShiftConfig` | 2 (fixture lama) |

`after()` test membersihkan fixture test. Tidak ada cleanup manual, tidak ada
drop/truncate, tidak ada database dibuat/dihapus.

## 6. Gate aktivasi

| Gate | Bukti | Status |
|---|---|---|
| `STAGE4_PERSIST_ACTIVATED = false` | `WeeklyPlanDetailPage.tsx:60` | Tetap |
| Handler persist berhenti saat gate false | `handlePersist()` early return | Tetap |
| Simpan/Timpa disabled | `persistDisabled` + `disabled` | Tetap |
| Setujui Overload / Rilis Produksi disabled | `disabled` di tab approval/release | Tetap |
| Request write dari UI produksi | QA Fase 6–7: 0 request persist/overwrite/approval/release | Tetap |
| Migration produksi | Tidak dijalankan; `wpc` tidak disentuh | Tetap |

Persistence produksi, approval, dan release tidak diaktifkan.

## 7. Kontrak API

Audit statis sebelumnya tetap berlaku: endpoint list/get/create/patch/cancel/
calculate, flag `persist=1`/`persistOverwrite=1`, bentuk
`WeeklyPlanCalculateResponse`, dan pemetaan error konsisten antara
`frontend/src/lib/weeklyPlanApi.ts` dan `backend/src/routes/weeklyPlan.ts`.
Tidak ada perubahan kontrak pada putaran ini.

## 8. File yang berubah

Hanya dokumentasi:

- `docs/superpowers/weekly-production-planning/STAGE4-INTEGRATION-VERIFICATION.md`
- `docs/superpowers/weekly-production-planning/PROGRESS.md`
- `docs/superpowers/weekly-production-planning/NEXT-STEP.md`

Tidak berubah: source frontend/backend, algoritma, schema, migration, `.env`,
Master Data, kalender, database produksi.

## 9. Blocker yang tersisa

1. Migration Stage 4 belum diterapkan ke `wpc`; UI produksi belum boleh
   diarahkan ke database produksi.
2. Keputusan bisnis A-02/A-06/A-08 masih pending (buffer, offset tanggal,
   efisiensi cycle time).
3. Lima part Assy masih `cycleTime` NULL.
4. Approval overload dan release produksi belum punya endpoint/kolom.
5. Shift dan kalender masih hard-code.
6. HTTP 409 dan alur persist lewat route belum diuji end-to-end; verifikasi UI
   sebelumnya memakai mock API.

## 10. Verdict

| Area | Verdict |
|---|---|
| Integrasi persistence (service) di database test | **Lulus** (5/5, schema cocok, audit bersih) |
| Integrasi persistence HTTP end-to-end via route | **Lulus** (10/10; lihat STAGE4-HTTP-E2E-VERIFICATION.md) |
| Kontrak API frontend ↔ backend | **Konsisten** |
| Gate aktivasi UI | **Tertutup** |
| Kesiapan produksi Stage 4 | **NO-GO** (tidak berubah) |

Kelulusan test ini membuktikan mekanisme persistence bekerja di database test,
baik melalui panggilan service langsung maupun melalui route backend
sebenarnya. Ini tidak mengubah status NO-GO operasional: migration produksi,
keputusan bisnis, Master Data, dan endpoint approval/release masih terbuka.
