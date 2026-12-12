# Weekly Production Planning — Assy

## Tujuan

Mengubah pembuatan instruksi produksi Assy dari scan collect otomatis menjadi
perencanaan mingguan yang dikendalikan Admin:

1. Stock baseline diverifikasi.
2. Admin memasukkan rencana customer collect mingguan.
3. Sistem menghitung kebutuhan produksi dari Master Data.
4. Beban dibagi ke Shift 1 dan Shift 2 agar sisa waktu produktif seimbang.
5. Admin menyetujui hasil perhitungan.
6. Sistem membuat production queue dari weekly plan.
7. Collect scan nantinya hanya melakukan Store Out.

## Ruang lingkup

- Fase pertama hanya **Assy**. Sub Assy belum termasuk.
- Tidak mengubah aturan supplier (Press Part, Child Part, Bolt, Nut).
- Tidak mengubah aturan shift operasional scan yang sudah berjalan.
- Perubahan Collect scan adalah tahap terakhir dan harus memakai mekanisme
  transisi yang dapat dibatalkan.

## Arsitektur singkat

```text
React (frontend/src)
  └─ halaman perencanaan dan hasil
       │ REST /api
Express (backend/src/routes)
       │ service murni + Prisma
       ├─ production planning engine (baru, terpisah dari UI)
       ├─ QueueItem lifecycle yang sudah ada
       ├─ applyStockMovement + LedgerEntry
       └─ PostgreSQL schema public
```

Aturan sumber tunggal:

- Kode: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`
- Database: `postgresql://postgres:***@localhost:5432/wpc?schema=public`
- Backend aktif: `http://127.0.0.1:4000/api`
- Frontend aktif: `http://127.0.0.1:5173/`
- Tidak memakai schema trial, worktree trial, port 4100/5273, atau skrip probe baru.

## Status Stage 2 — Stock baseline

Stage 2 **Verification Complete — Known Limitation** (2026-12-11). Tanpa schema,
migration produksi, atau perubahan data operasional.

- Endpoint: `POST /api/inventory/adjustment`, admin-only.
- Rumus: `adjustment = hitung fisik − store sistem`; kirim `newStore` absolut.
- Semua perubahan lewat `applyStockMovement` → `LedgerEntry` +
  `AuditLog` dalam satu transaksi.
- `delta = 0` ditolak tanpa ledger; hasil negatif ditolak.
- `idempotencyKey` opsional; duplikat hanya sukses bila backend membuktikan
  part + signature sama; selain itu 409 konflik.
- Halaman: `/inventory/baseline` (menu Inventory Control, hanya Admin).
- Input kosong invalid, bukan nol. Pending changes dihitung dari seluruh data.
- Test dipisah: `npm test` (unit, tanpa DB) dan `npm run test:db` (wajib
  `WPC_TEST_DB=1` + `WPC_TEST_DATABASE_URL` database `wpc_test_*`).
- Verifikasi 2026-12-11: database test `wpc_test_20261211_ca4e0e`, concurrency
  A–F 7 pass, HTTP E2E 12 pass, backend unit 174, frontend 198, database test
  dihapus. `wpc` tidak berubah.
- **Gap**: key yang sama untuk dua Part Number berbeda secara bersamaan masih
  membuat double apply. Jaminan idempotency hanya per Part Number sampai tabel
  idempotency dengan unique global disetujui.
- Buffer 4 jam (A-02) tidak dipakai dan tidak diubah.

## Status Stage 3 — Weekly Customer Collect Plan

Stage 3 **Implementation Complete** (2026-12-11).

- **Schema**: 3 model baru (`WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay`) + relasi. Migration `20261211042903_add_weekly_production_plan` applied to production `wpc`.
- **Core Library** (`backend/src/lib/weeklyPlan.ts`):
  - Collect dates dari `AppSetting production-calendar` (workdays `[1..6]`, `holidays`), bukan A-06 offset
  - Distribusi harian: `splitEvenly(total, days)` — remainder ke tanggal paling awal
  - Validasi master data: cycle time missing → `masterDataStatus: 'MISSING_CYCLE_TIME'`, `masterDataIssues: { cycleTime: 'missing' }`; draft tetap bisa disimpan
  - Zod schema create/edit/cancel
  - 19 unit test pass
- **API Routes** (`backend/src/routes/weeklyPlan.ts`):
  - `GET /api/weekly-plan` — list (all authenticated roles)
  - `GET /api/weekly-plan/:id` — detail (all authenticated roles)
  - `POST /api/weekly-plan` — create draft (admin only)
  - `PATCH /api/weekly-plan/:id` — edit draft (admin only, status draft only)
  - `POST /api/weekly-plan/:id/cancel` — cancel draft (admin only, min 10 char reason, status draft only)
- **Validation**: Hanya part Assy aktif, unique per plan, `customerCollectQty > 0`, `periodStart <= periodEnd`, min 1 working day.
- **Master Data Snapshot** di line: `model`, `line`, `qtyPerKanban` (dari `packaging` atau `KanbanPartConfig`), `kanbanRequired`, `cycleTimeSeconds`, `masterDataStatus`, `masterDataIssues`.
- **Integration Tests** (`backend/tests/db/weeklyPlan.test.ts`): 15 test, 15 pass (create, list, detail, edit, cancel, auth, validation).
- **Frontend**:
  - Types: `WeeklyProductionPlan`, `WeeklyProductionPlanLine`, `WeeklyProductionPlanDay`, `PartMaster`, `CreateWeeklyPlanRequest`, `EditWeeklyPlanRequest`, `CancelWeeklyPlanRequest`, `MasterDataSnapshot`, `WeeklyPlanFilters`
  - API client: `frontend/src/lib/weeklyPlanApi.ts`
  - Lib: `frontend/src/lib/weeklyPlanLib.ts` (splitEvenly, generateWorkingDays), `utils.ts` (formatDateIndo, parseDateOnly)
  - Pages: `WeeklyPlanListPage.tsx` (filter status, aksi Edit/Cancel), `WeeklyPlanFormPage.tsx` (create/edit, validasi client-side, preview distribusi)
  - Navigation: Menu Admin "Weekly Production Plan"
  - Routes: `/production/weekly-plan`, `/production/weekly-plan/create`, `/production/weekly-plan/edit/:id`
- **Verification**: Backend unit 193 pass, integration 15 pass, frontend build pass, backend typecheck pass, prisma validate pass. Test DB `wpc_test_20261211` created, tests run, dropped. Production `wpc` unchanged.
- **Production fields** (`productionDate`, `targetShift`, `plannedQtyPcs`, `allocationStatus`, `releaseKey`, `releasedAt`) nullable and unused until Stage 4.

## Dokumen

| Dokumen | Isi |
|---|---|
| [STAGE-0-BASELINE.md](./STAGE-0-BASELINE.md) | Laporan arsitektur, workflow lama, model, API, risiko, baseline test |
| [STAGE-1-BUSINESS-RULES.md](./STAGE-1-BUSINESS-RULES.md) | Business rules, kapasitas, algoritma keseimbangan shift, rancangan tabel, enam contoh, review findings |
| [PROGRESS.md](./PROGRESS.md) | Status semua stage dan bukti penyelesaian |
| [CHANGELOG.md](./CHANGELOG.md) | Catatan perubahan source code |
| [DECISIONS.md](./DECISIONS.md) | Keputusan dan pertanyaan bisnis |
| [TEST-REPORT.md](./TEST-REPORT.md) | Perintah dan hasil test |
| [ROLLBACK.md](./ROLLBACK.md) | Rencana rollback |
| [STAGE-2-FINAL-VERIFICATION-PLAN.md](./STAGE-2-FINAL-VERIFICATION-PLAN.md) | Rencana verifikasi final Stage 2: concurrency, HTTP E2E, guard database test, alternatif idempotency |
| [NEXT-STEP.md](./NEXT-STEP.md) | Instruksi melanjutkan sesi berikutnya |

## Daftar stage

| Stage | Nama | Status |
|---|---|---|
| 0 | Baseline dan discovery | Selesai |
| 1 | Business rule dan algorithm design | Revisi 3, Ready for Approval |
| 2 | Stock baseline | Verification Complete — Known Limitation |
| 3 | Weekly Customer Collect Plan | **Implementation Complete** |
| 4 | Production planning engine | Belum mulai |
| 5 | Production plan result UI | Belum mulai |
| 6 | Approval dan production queue release | Belum mulai |
| 7 | Collect workflow transition | Belum mulai |
| 8 | Regression, performance, handover | Belum mulai |

## Prinsip yang tidak boleh dilanggar

- Jangan reset, truncate, atau menghapus data operasional.
- Jangan mengganti `DATABASE_URL`.
- Jangan menjalankan migration pada database produksi tanpa persetujuan.
- Jangan menjalankan `apply-fixes`.
- Jangan commit atau push.
- Setiap perubahan stok harus melalui ledger dan audit.
- Operasi stok dan print harus idempotent.
- Perhitungan bisnis tidak boleh berada di komponen React.
- Customer demand tidak boleh hilang karena pembulatan.
- Pembagian shift menyeimbangkan sisa waktu, bukan proporsi kapasitas.
- Kanban utuh tidak dipecah antarshift.
- Release weekly plan tidak boleh aktif sebelum antrean otomatis dari collect scan
  dihentikan (feature flag Stage 6–7).
