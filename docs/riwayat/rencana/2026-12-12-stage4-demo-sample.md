# Stage 4 Demo Sample — Isolated Demo Plan

**Date:** 2026-12-12
**Status:** Approved approach A (separate demo server)
**Goal:** Show the existing Stage 4 allocation algorithm with five `DEMO_ONLY` cycle times, without touching production data, production routes, or the production UI.

## Safety boundaries

- No Prisma in the demo path. No database connection, no migration, no seed.
- No auth, no production routes, no production frontend change.
- Demo server only starts when `WPC_STAGE4_DEMO=1` is set. Normal `npm run dev` never loads it.
- All output carries `DEMO DATA — BUKAN DATA AKTUAL PRODUKSI`.
- A-02, A-06, A-08 stay pending. Raw cycle time, no 0.85 correction, no buffer formula, no date offset.

## Task 1 — Extract the pure allocation core

**File:** `backend/src/lib/productionPlanningCore.ts` (new), `backend/src/services/productionPlanning.service.ts` (edit)

1. Move into the new core module, unchanged:
   - `SHIFT_CAPACITY_S1`, `SHIFT_CAPACITY_S2`, `MAX_CAPACITY`
   - `determinePhase`, `resolveCapMinutes`, `buildShiftAllocationFromUnits`
   - `PartShiftAllocation`, `DailyAllocation`
2. Add plain input types `PlanningDayInput`, `PlanningLineInput`, `PlanningOptions`.
3. Add `computePlanAllocations(lines, options)` containing the current body of `calculatePlanProduction` from the per-date grouping through `weeklySummary`, reading `cycleTimeSeconds` from the input instead of `line.part.cycleTime`.
4. `calculatePlanProduction` keeps its Prisma load and draft check, maps the loaded plan to `PlanningLineInput[]`, calls the core, and returns `{ plan, dailyAllocations, weeklySummary }`.
5. Service re-exports the moved constants/types/functions so existing imports keep working. Behavior must stay identical.

**Test:** `backend/tests/unit/productionPlanningCore.test.ts` — build two lines with known cycle times, assert totals, shift split, and `MASTER_DATA_MISSING` when cycle time is null.

## Task 2 — Demo fixture

**File:** `backend/src/demo/stage4DemoFixture.ts` (new)

- `DEMO_LABEL = 'DEMO DATA — BUKAN DATA AKTUAL PRODUKSI'`
- `DEMO_CYCLE_TIMES`: 5220AU50 57, 5220BA42 62, 75110B000P 68, 75110C000P 74, 75114W000P 81 (seconds/pcs).
- `DEMO_PARTS`: same five parts, `line: 'Robot G'`, `type: 'Assy'`, `status: 'active'`, packaging 39/39/25/25/35, cycle time from the table, `cycleTimeSource: 'DEMO_ONLY'`.
- One fixture object, easy to replace later.

**Test:** `backend/tests/unit/stage4Demo.test.ts` — five parts and values exactly, unit seconds, `DEMO_ONLY` marker, label text.

## Task 3 — Demo server and page

**File:** `backend/src/demo/stage4DemoServer.ts` (new)

- `assertDemoEnabled(env)` guard: without `WPC_STAGE4_DEMO=1`, print how to start and exit non-zero.
- Express app, no Prisma/auth/production routes.
- Port `WPC_STAGE4_DEMO_PORT` default `4300`.
- `GET /` serves one self-contained HTML page: demo banner, fixture table, weekly plan form (period + qty per part).
- `GET /api/fixtures` returns the demo master data.
- `POST /api/calculate` builds days with `collectDatesInPeriod` + `distributeDays` (same helpers as production), calls `computePlanAllocations`, stores the draft in memory, returns allocations.
- `GET /api/drafts`, `GET /api/drafts/:id` read in-memory drafts only.
- Page shows per-day total minutes, S1/S2 kanban, overtime, overload, backlog, per-part rows.

**Test:** guard test inside `stage4Demo.test.ts`.

## Task 4 — Documentation

**File:** `docs/superpowers/weekly-production-planning/STAGE4-DEMO-SAMPLE.md` (new)

Running steps, fixture values, what the demo shows, what it does not prove, pending decisions, zero production DB impact.

## Task 5 — Verification

- `npm test` (unit only, no DB, no port 4000)
- `npm run typecheck`
- `npm run build`
- Start demo with `WPC_STAGE4_DEMO=1`, smoke-test `POST /api/calculate`.

No commit, no push.
