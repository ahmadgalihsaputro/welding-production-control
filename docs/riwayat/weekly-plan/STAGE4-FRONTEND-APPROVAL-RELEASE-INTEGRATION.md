# Stage 4 Frontend Approval & Release Integration (2026-12-16)

Integrasi UI Approval & Production Release (fase 6–7) dengan API backend asli.
**Gate `STAGE4_PERSIST_ACTIVATED = false` tetap tertutup** — semua tombol Save /
Overwrite / Approval / Release tetap disabled dan tidak mengirim request HTTP.

## 1. API client & types

Sumber kontrak: `backend/src/routes/weeklyPlan.ts` + `backend/src/services/productionPlanning.service.ts`.

- Endpoint approve: `POST /api/weekly-plan/:id/approve` (admin), body `{ reason?: string }`.
  Reason wajib min 10 karakter hanya saat plan overload. 409 bila sudah approved.
- Endpoint release: `POST /api/weekly-plan/:id/release` (admin), body
  `{ releaseReason: string }` (min 5, maks 200) + `queuePrefix?` opsional.
  Idempoten via `releaseKey`; `numKanbans = ceil(plannedQtyPcs / qtyPerKanban)`,
  satu QueueItem per kanban. 403 bila plan belum approved.
- Tipe baru di `frontend/src/types/index.ts`: `WeeklyPlanStatus` + `'approved'`,
  `WeeklyPlanDay.releaseKey/releasedAt`, `WeeklyPlanApprovalInput/Response`,
  `WeeklyPlanReleaseInput/Response`, `WeeklyPlanReleaseDetail`,
  `WeeklyPlanReleaseDayStatus`.
- Fungsi baru di `frontend/src/lib/weeklyPlanApi.ts`:
  `approveWeeklyPlan()`, `releaseWeeklyPlanToQueue()`,
  `describeApprovalError()`, `describeReleaseError()`.
  Pemetaan error: 400 → pesan blocker backend (`CYCLE_TIME_MISSING`,
  `SHIFT_CONFIG_MISMATCH`, `CALENDAR_SOURCE`, `NO_ACTIVE_SHIFT`), 403 → pesan
  backend, 409 → pesan muat ulang, 500/network(0) → fallback generik.

## 2. Alur UI (`frontend/src/pages/production/WeeklyPlanDetailPage.tsx`)

- `handleApprove`: validasi reason (min 10 bila overload), panggil API, tampilkan
  callout sukses dengan field respons backend.
- `handleRelease`: validasi `releaseReason` (min 5), konfirmasi jumlah QueueItem
  yang akan dibuat, panggil API, tampilkan ringkasan per Part / tanggal /
  shift dari `details[]` (plannedQtyPcs, backlog, releasedQty, status).
- Kedua handler: early return saat gate tertutup — tidak ada HTTP request.
- RBAC: Admin melihat kontrol + input reason; Leader/Operator hanya melihat
  callout monitoring. Backend tetap sumber otorisasi.
- Release quantity = `plannedQtyPcs` persis; backlog disimpan terpisah dan
  tidak pernah masuk QueueItems.

## 3. Gate

`STAGE4_PERSIST_ACTIVATED = false` (`WeeklyPlanDetailPage.tsx` line 60).
`getApprovalReleaseDisabledReasons()` (`approvalReleaseView.ts`) menyebut
pemblokir bisnis/konfigurasi (A-02/A-06/A-08, migrasi produksi menunggu
persetujuan), bukan "endpoint tidak ada". Endpoint approve/release sudah ada di
backend; gate ditutup karena keputusan bisnis dan migrasi belum disetujui.

## 4. Verifikasi

- Frontend test: **268/268 lulus** (termasuk 12 skenario regresi
  `frontend/tests/weeklyPlanStage4ApprovalRelease.test.ts` — approve overload
  tanpa reason → 400, approve sukses, 403 non-admin, 409 duplikat,
  release sukses dengan `details[]`, ringkasan per part/tanggal/shift,
  plannedQtyPcs eksakt + backlog tidak masuk QueueItems, release plan belum
  approved → 403, duplikat release, non-admin release, network/500 → pesan
  generik, gate tertutup → 0 HTTP request).
- `npm run typecheck` lulus, `npm run build` lulus.
- Tanpa request operasional ke DB produksi `wpc`; test memakai mock API.

## 5. Yang tidak diubah

- Algoritma kalkulasi, A-02/A-06/A-08, Master Data / ShiftConfig /
  ProductionCalendar, migration, `.env` / `DATABASE_URL`.
- Backend tidak diubah sama sekali.

## 6. Langkah aktivasi nanti (saat gate dibuka)

1. Keputusan A-02/A-06/A-08 + cycle time final.
2. Migrasi produksi disetujui & diterapkan.
3. Set `STAGE4_PERSIST_ACTIVATED = true` secara terkendali dengan audit.
