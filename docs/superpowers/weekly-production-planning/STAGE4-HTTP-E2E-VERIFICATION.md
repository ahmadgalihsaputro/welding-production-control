# Stage 4 — Verifikasi HTTP End-to-End Persistence

Tanggal: 2026-12-15
Commit acuan: `eb49ed7` (lokal, tanpa push)
Database test: `wpc_test_20261212` (loopback `127.0.0.1:5432`)
File tes baru: `backend/tests/db/stage4PersistHttp.test.ts`
Sifat: verifikasi; tanpa commit, tanpa push, tanpa migration, tanpa perubahan data permanen.

## 1. Ringkasan

| Area | Hasil |
|---|---|
| Preflight env + `current_database()` | **Lulus** |
| Schema Stage 4 (read-only) | **19/19 kolom, 2 migration selesai** |
| Tes HTTP end-to-end baru | **10/10 lulus**, 0 fail |
| Tes service persist existing | **5/5 lulus** (tidak diubah) |
| Backend unit | **280/280 lulus** (tidak diubah) |
| Backend typecheck | **Lulus** |
| Gate aktivasi UI | **Tetap tertutup** |
| Database produksi `wpc` | **Tidak disentuh** |
| Commit/push | **Tidak** |

## 2. Audit rute (sesuai source aktual)

Route `POST /api/weekly-plan/:id/calculate` di `backend/src/routes/weeklyPlan.ts`:

- Middleware `authenticate` + `requireRole('admin')` pada calculate/create/patch/cancel.
- Query parameter: `persist=1` (aktifkan persist), `persistOverwrite=1` (izinkan timpa duplikat).
- `persistProductionAllocation(planId, dailyAllocations, { overwrite })` di `backend/src/services/productionPlanning.service.js`.
- `DuplicateAllocationError` → HTTP 409: `'Allocation already persisted for this plan. Recalculating requires explicit overwrite (persistOverwrite=1).'`
- Plan non-draft → 400 `'Only draft plans can be calculated.'` (dari service, lewat route).
- Non-admin → 403.
- Response: `operationalReady`, `persistResult.daysUpdated`, `plan`, `weeklySummary`, `dailyAllocations[*]` dengan `lines[*].{plannedQtyPcs, s1Pcs, s2Pcs, backlogPcs, ...}`.
- Tidak ada endpoint approval/release di router.

`testServer.ts`: guard `testDbGuard.js` di-import paling awal, preflight `SELECT current_database()` harus cocok dengan `WPC_TEST_DATABASE_URL`, server listen di port ephemeral di `127.0.0.1`, port 4000 ditolak.

## 3. Preflight

Keberadaan env diperiksa tanpa menampilkan nilai:

- `WPC_TEST_DB` ada.
- `WPC_TEST_DATABASE_URL` ada.

```text
[preflight] WPC_TEST_DB=1
[preflight] database=wpc_test_20261212
[preflight] host=127.0.0.1 port=5432
[preflight] credential: tidak ditampilkan
[preflight] guard: OK, current_database() cocok
```

`current_database()` tepat `wpc_test_20261212`, host loopback. `.env` tidak dibaca, `DATABASE_URL` proses tidak diubah, tidak ada migration.

## 4. Hasil tes HTTP end-to-end (serial, `--test-concurrency=1`)

| # | Skenario | Endpoint | Status HTTP | Hasil |
|---|---|---|---|---|
| 1 | Calculate preview tanpa persist — alokasi belum tersimpan | `POST /:id/calculate` | 200 | `persistResult = null`; 2 alokasi harian; `allocationStatus`/`plannedQtyPcs` null di DB; invariant pcs/menit terpenuhi |
| 2 | Calculate dengan `persist=1` — data tersimpan | `POST /:id/calculate?persist=1` | 200 | `persistResult.daysUpdated = 2`; baris hari dibaca ulang cocok dengan response |
| 3 | GET detail baca hasil tersimpan | `GET /:id` | 200 | `allocationStatus`, `productionDate`, `plannedQtyPcs` + `backlogPcs` = `customerCollectQty` terbaca melalui route |
| 4 | Duplicate persist ditolak | `POST /:id/calculate?persist=1` (kali 2) | **409** | Pesan menyebut `persistOverwrite=1`; 2 baris hari tetap ada, tidak bertambah |
| 5 | `persistOverwrite=1` timpa tanpa duplikat | `POST /:id/calculate?persist=1&persistOverwrite=1` | 200 | `daysUpdated = 2`; jumlah baris hari tetap 2, ID unik |
| 6 | Response overwrite konsisten dengan DB | overwrite lalu GET/re-read | 200 | Response dan baris DB konsisten; preview setelahnya tidak mengubah data tersimpan (`updatedAt` dan alokasi utuh) |
| 7 | User non-Admin ditolak | `POST /:id/calculate` (+ persist/overwrite) dengan token leader | **403** | 3× 403; tidak ada perubahan data |
| 8 | `cycleTime` hilang → `MASTER_DATA_MISSING` | `POST /:id/calculate` | 200 | `operationalReady = false`, `masterDataIssues` non-kosong, menit 0, tidak ada inventemen; preview tidak menulis DB |
| 9 | Plan bukan draft ditolak | `POST /:id/calculate`, `?persist=1` pada plan `approved` | **400** | `'Only draft plans can be calculated.'` melalui route, tidak ada data yang ditulis |
| 10 | Gagal tanpa data parsial | `POST /:id/calculate?persist=1` (overload melebihi range integer) | **400** | Bukan 409; semua baris hari tetap `allocationStatus = null` |

Bukti read-back: tes 2–3 dan 6 membandingkan response route dengan baris `WeeklyProductionPlanDay` yang dibaca langsung dari database — cocok.

Invarian data yang terbukti lewat response route:

- `plannedQtyPcs = s1Pcs + s2Pcs` per baris.
- `plannedQtyPcs + backlogPcs = customerCollectQty` per hari; total alokasi + backlog = total demand mingguan.
- `s1NormalMinutes + s1OvertimeMinutes + s1NormalSpareMinutes + s1OvertimeSpareMinutes = 680` (S1), `570` (S2) per hari yang memiliki alokasi shift.
- Overwrite tidak menggandakan `WeeklyProductionPlanDay` (jumlah baris dan ID tetap).
- Preview tidak mengubah data tersimpan.

## 5. Perbandingan: tes service vs tes HTTP end-to-end

| Aspek | `stage4Persist.test.ts` (service) | `stage4PersistHttp.test.ts` (HTTP) |
|---|---|---|
| Lakaran | Memanggil `persistProductionAllocation` langsung | Melalui route Express sebenarnya dengan `fetch` |
| Duplikat | `DuplicateAllocationError` ditangkap tes | **HTTP 409 diterima dari route** (terverifikasi) |
| RBAC | Tidak diuji | Admin ✓, leader ditolak 403 ✓ |
| Non-draft | Ditolak service | Ditolak lewat route, HTTP 400 ✓ |
| Read-back | Prisma langsung | Lewat `GET /:id` route ✓ |
| Rollback transaksi | Transaksi gagal → tidak ada perubahan | Gagal pada tahap calculate → tidak ada data ditulis |

Kedua berjalan serial, database test yang sama, bersih setelahnya.

## 6. Audit database setelah tes (read-only, `wpc_test_20261212`)

| Tabel / filter | Baris |
|---|---|
| `WeeklyProductionPlan` | 0 |
| `WeeklyProductionPlanLine` | 0 |
| `WeeklyProductionPlanDay` | 0 |
| Hari dengan `allocationStatus` terisi | 0 |
| Fixture `HTTP4-%` (part + stock) | 0 |
| `ShiftConfig` | 2 (fixture lama) |

Cleanup dilakukan oleh hook `after()` tes, bukan bersih manual. Tidak ada drop/truncate, tidak ada database dibuat/dihapus.

## 7. Gate aktivasi — tetap tertutup

| Gate | Bukti | Status |
|---|---|---|
| `STAGE4_PERSIST_ACTIVATED = false` | `WeeklyPlanDetailPage.tsx:60` | Tetap |
| Handler persist berhenti saat gate false | `handlePersist()` early return | Tetap |
| Simpan/Timpa disabled | `persistDisabled` + `disabled` | Tetap |
| Setujui Overload / Rilis Produksi disabled | `disabled` di tab approval/release | Tetap |
| Tidak ada endpoint approval/release | Router weekly plan | Tetap |
| Request write dari UI produksi | 0 request persist/overwrite/approval/release (QA Fase 6–7) | Tetap |
| Port 4000 | Bebas, tidak ada server operational | Tetap |

Persistence produksi, approval, dan release tidak diaktifkan. Gate tidak dibuka.

## 8. File yang berubah

- Baru: `backend/tests/db/stage4PersistHttp.test.ts` (tes HTTP end-to-end)
- Baru: `docs/superpowers/weekly-production-planning/STAGE4-HTTP-E2E-VERIFICATION.md`
- Diperbarui: `docs/superpowers/weekly-production-planning/STAGE4-INTEGRATION-VERIFICATION.md`, `PROGRESS.md`, `NEXT-STEP.md`

Tidak berubah: source frontend/backend, algoritma, schema, migration, `.env`, Master Data, kalender, database produksi. Commit tetap `eb49ed7`. Tanpa commit/push.

## 9. Blocker yang tersisa (Stage 4 tetap NO-GO operasional)

1. HTTP 409 dan alur persist lewat route sekarang **terverifikasi end-to-end di database test**.
2. Migration Stage 4 belum diterapkan ke `wpc`; UI produksi belum boleh diarahkan ke database produksi.
3. Keputusan bisnis A-02/A-06/A-08 masih pending.
4. Lima part Assy masih `cycleTime` NULL.
5. Approval overload dan release produksi belum punya endpoint/kolom.
6. Shift dan kalender masih hard-code.

## 10. Verdict

| Area | Verdict |
|---|---|
| HTTP end-to-end persistence di database test | **Lulus** (10/10, route asli, 409 via request sebenarnya) |
| Service-level persistence | **Lulus** (5/5, tidak berubah) |
| Kontrak API frontend ↔ backend | **Konsisten** (audit statis) |
| Gate aktivasi UI | **Tertutup** |
| Kesiapan produksi Stage 4 | **NO-GO** (tidak berubah) |

Kelulusan ini membuktikan mekanisme persistence bekerja melalui route backend sebenarnya di database test. Tidak mengubah status NO-GO operasional.
