# Weekly Plan History and Safe Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the default list focused while Admins can cancel unused schedules or permanently remove plans without production evidence.

**Architecture:** Derive `Riwayat` in the Prisma list filter, without a job or migration. Reuse existing queue archival and plan history conventions; lock the plan and related queue items before any destructive transition.

**Tech Stack:** Express, Prisma/PostgreSQL, React/Vite, Node test runner.

**Spec:** `docs/riwayat/spesifikasi/2026-12-24-weekly-plan-history-cleanup.md`

## Global Constraints

- Workspace utama saja; test mock, jangan mutasi database `public` atau gunakan trial database.
- Jangan mengubah perubahan lokal yang tidak berkaitan; jangan commit atau push.
- Hapus harus Admin-only, menolak print/scan/revisi/produksi, dan memberi alasan penolakan.
- Tampilkan tombol Admin di samping Edit; rencana belum selesai tidak boleh menghilang dari daftar aktif.

## Review Focus

- Tanggal berakhir hari ini tetap aktif; tanggal yang lewat tetapi antrean belum selesai tetap aktif.
- Pencetakan parsial atau status `printing` tidak berarti selesai dan tidak boleh disembunyikan.
- Queue item yang sudah archived tetapi pernah dicetak atau di-scan menghalangi Hapus.
- Print job atau scan event berlomba dengan penghapusan: perubahan gagal/rollback, bukan menghapus bukti.
- Rencana tanpa queue atau rencana cancelled tidak salah masuk Riwayat otomatis.

---

### Task 1: Daftar aktif dan Riwayat otomatis

**Files:**
- Modify: `backend/src/modules/weekly-plan/weeklyPlanList.ts`
- Modify: `backend/src/modules/weekly-plan/weeklyPlanRoutes.ts` (GET status validation)
- Modify: `backend/tests/unit/weeklyPlanList.test.ts`
- Modify: `frontend/src/pages/production/WeeklyPlanListPage.tsx` (status filter)

**Interfaces:**
- `weeklyPlanListWhere(status?: string, search?: string, today?: Date): Prisma.WeeklyProductionPlanWhereInput`
- Add status `history`: past `productionEnd ?? periodEnd`, at least one non-archived queue item, none non-archived with `printStatus !== printed` and `status !== complete`.

- [x] Write failing unit tests for active/history filter, search, today boundary, incomplete/partial queues, empty queue, cancelled plan.
- [x] Run `node --import=tsx --test tests/unit/weeklyPlanList.test.ts` in `backend`; confirm failure.
- [x] Implement filter and route validation, add `Riwayat` option. Do not change existing status values.
- [x] Run targeted tests and frontend typecheck.

### Task 2: Cancel approved schedules safely

**Files:**
- Create: `backend/src/modules/weekly-plan/weeklyPlanCancel.ts`
- Modify: `backend/src/modules/weekly-plan/weeklyPlanRoutes.ts` (POST cancel)
- Create: `backend/tests/unit/weeklyPlanCancel.test.ts`
- Modify: `frontend/src/pages/production/WeeklyPlanListPage.tsx` (Batalkan beside Edit)
- Modify: `frontend/tests/weeklyPlanDelete.test.ts` (contract adjustment)

**Interfaces:**
- `cancelWeeklyPlanWithQueue(id: string, actor: { id: string; name: string }, reason?: string): Promise<WeeklyPlanCancelResult>`
- Return tagged result for missing, invalid status, blocked active queue, and success.
- Existing `cancelWeeklyPlan(id, {})` frontend API stays unchanged.

- [x] Write failing mocked transaction tests for draft, approved waiting/pending, print jobs, scans, started/printed queue, history, rollback.
- [x] Run targeted tests and confirm failure without database access.
- [x] Implement atomic cancel and removal of unused queue and release slots; keep draft behavior and reject unsafe items.
- [x] Show `Batalkan` for Admin on draft/approved; update confirmation to mention ASSY queue removal.
- [x] Run targeted backend/frontend tests and typechecks.

### Task 3: Guarded permanent deletion for untouched schedules

**Files:**
- Modify: `backend/src/modules/weekly-plan/weeklyPlanDelete.ts`
- Modify: `backend/src/modules/weekly-plan/weeklyPlanRoutes.ts` (DELETE status/result mapping)
- Modify: `backend/tests/unit/weeklyPlanDelete.test.ts`
- Modify: `frontend/src/pages/production/WeeklyPlanListPage.tsx` (Hapus and confirmation)
- Modify: `frontend/tests/weeklyPlanDelete.test.ts`

**Interfaces:**
- `deleteWeeklyPlanWithQueue(id: string): Promise<WeeklyPlanQueueDeleteResult>` returns `deleted | not-found | not-eligible | has-dependencies | has-production-evidence`.
- Remove unused `deleteDraftWeeklyPlan(id)` and update its existing tests together.

- [x] Write failing mocked tests for untouched draft and approved (including archived queue), revisions, printed/started/scan/print-job/stock evidence, failures midway.
- [x] Run targeted tests and confirm failure.
- [x] Lock plan and queue items, verify all dependencies, delete only owned queue items and slots before days/lines/plan in one transaction.
- [x] Show `Hapus permanen` for Admin on draft/approved/cancelled; confirmation names queue removal and History loss; expose 409 reason.
- [x] Run targeted tests and typechecks.

### Task 4: Final verification

**Files:**
- Modify: `docs/riwayat/spesifikasi/2026-12-24-weekly-plan-history-cleanup.md` (record validated decisions only if needed)

- [x] Run `npm test`, `npm run typecheck`, `npm run build` independently in `backend` and `frontend`, using repository defaults.
- [x] Inspect `git diff --check` and status; confirm no database mutations or remote push.
- [x] Read-only verify source and live Vite output include actions and backend route; do not click destructive controls.

## Rulings

- Ruling: Do not make a separate worktree or commit. WPC single-source and user's existing uncommitted work take priority. Review includes untracked files.
- Ruling: Treat `cancelled` plans as eligible for guarded Hapus. This lets Admin remove cancelled trials without erasing production evidence.
- Ruling: On cancellation, delete only unused queue items and owned release slots rather than archive them. Archived slots would block replacements because of the unique part/date/shift index. The plan and History remain.
- Ruling: Derive `Riwayat` using Jakarta date and production end when set, otherwise period end. Incomplete past work remains active.
