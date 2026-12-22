# Weekly Preview Shift and Box Rules Implementation Plan

> **For agentic workers:** Use this plan task-by-task. Steps use checkbox syntax.

**Goal:** Keep demand on its collect date, default to full boxes, balance feasible Kanban PCS across shifts per week, and preserve Stage 4 gates.

**Architecture:** Extend pure planning inputs/output for partial-box mode and per-day capacity-aware weekly shift choice. Read packaging and live cycle time from `ProductionPart`; keep preview-only options in the calculate request. Add a scoped result-card grid without changing shared dashboard cards.

**Tech Stack:** TypeScript, Node test runner, React, CSS, PostgreSQL UAT test DB.

**Spec:** User request dated 2026-12-18 in conversation.

## Global Constraints
- Tests that write DB must target only `wpc_test_20261212/public` via the existing guard.
- Do not change Master Data, Stock, Ledger, inventory, ShiftConfig, schema, or migrations.
- Do not run persist, approval, release, or enable Stage 4.
- Keep `productionDate = collectDate`; no demand leveling between dates.
- Full Box is default; partial boxes require explicit preview option.

## Review Focus
- Missing, zero, or invalid Cycle Time must create no production units and remain `MASTER_DATA_MISSING`.
- A shift capacity smaller than one Kanban must leave that Kanban in backlog.
- Partial-disabled remainder must count in backlog and invariants without consuming shift capacity.
- Date-specific demand must remain unchanged after preview and each PN/date must reconcile.
- Preview mode must not mutate persisted plan demand or activate any Stage 4 write route.

## Files
- Modify `backend/src/lib/kanbanAllocation.ts` and `backend/src/lib/productionPlanningCore.ts` for full/partial unit creation, fixed-date weekly shift balancing, backlog, and breakdowns.
- Modify `backend/src/routes/weeklyPlan.ts` and `backend/src/services/productionPlanning.service.ts` to use Master Part packaging/live Cycle Time and pass preview options.
- Modify `backend/src/middleware/stage4Operations.ts` only to remove the approved provisional blocker.
- Modify `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, and `frontend/src/styles/components.css` for explicit partial option and scoped summary cards.
- Extend focused backend unit/service tests and frontend source/layout tests. Run guarded UAT integration only if existing test harness remains safely scoped.
- Update `NEXT-STEP.md` and `PROGRESS.md` after verification.

## Tasks
1. Add failing backend tests for box mode, Master Part packaging, live Cycle Time, fixed-date demand, weekly PCS balance/capacity, no split Kanban, and daily/weekly reconciliation.
2. Implement pure Kanban unit and weekly shift allocation behavior; run focused unit tests.
3. Add failing API/service tests for preview option and live Master Data values; wire preview-only request option with no persistence.
4. Remove only `CYCLE_TIMES_PROVISIONAL`; test missing Cycle Time and confirm Stage 4 environment/persistence gates remain closed.
5. Add failing frontend tests for the Partial Box toggle and scoped 3/2/1-column card grid; implement UI/CSS.
6. Run focused suites, full backend/frontend tests, typechecks, and builds. Run UAT DB tests only with guarded URL and record DB identity.
7. Verify UAT Preview in browser without persistence; capture screenshot and read-only DB values, then update status docs.
