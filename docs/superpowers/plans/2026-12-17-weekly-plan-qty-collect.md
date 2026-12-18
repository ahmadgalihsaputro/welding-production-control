# Weekly Plan Qty Collect Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add safe date-specific Qty Collect to the existing Weekly Plan workflow and improve plan list/history without schema changes.

**Architecture:** Keep daily demand in `WeeklyProductionPlanDay`, with one row for every selected Part Number and working date. Accept legacy weekly-total API inputs while validating new complete daily inputs; preserve allocation/release fields and block destructive edits after Stage 4 persistence.

**Tech Stack:** TypeScript, React 18, Express, Zod, Prisma 5, Node test runner, DOMShell browser inspection.

**Spec:** `docs/superpowers/specs/2026-12-17-weekly-plan-qty-collect-ux-design.md`

## Global Constraints

- Use only primary workspace `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Do not change production database data, run migrations/DDL, or change `DATABASE_URL`.
- Do not activate Stage 4 or alter A-02, A-04, A-06, A-08, live Cycle Time, ShiftConfig, ProductionCalendar, or RBAC.
- Preserve legacy weekly-total create/update API payloads and route compatibility.
- Never treat a blank cell as zero; require explicit non-negative daily values before save and calculation.
- Confirm before a period change removes any entered daily quantity.
- Default list includes all non-cancelled plans, including plans with released day rows; cancelled plans require history filter.
- Support 33 production lines and 300+ Part Numbers through search, grouping, bulk selection, pagination, keyboard navigation, and Excel paste.
- Do not commit or push.

## Review Focus

- Blank, zero, and positive daily demand: backend rejects incomplete daily payloads; frontend blocks save until every date is explicit.
- A period change that drops entered values: confirmation cancel leaves dates and quantities unchanged.
- Day rows containing persisted allocation or release data: Draft edit rejects before deleting/recreating any rows.
- Legacy weekly-total clients: continue to create/update evenly distributed days.
- 300+ Part Numbers and filtered/paginated rows: selected values remain in complete form state and payload.

---

## File Map

- Modify `backend/src/lib/weeklyPlan.ts`: legacy/daily request schemas and pure daily validation/mapping.
- Modify `backend/src/routes/weeklyPlan.ts`: daily persistence, complete-date checks, allocation edit guard, optional cancel reason, default non-cancelled filter.
- Modify `backend/tests/unit/weeklyPlan.test.ts`: schema and mapping coverage.
- Modify `backend/tests/db/weeklyPlan.test.ts`: guarded HTTP compatibility and persistence coverage.
- Modify `frontend/src/types/index.ts` and `frontend/src/lib/weeklyPlanApi.ts`: compatible daily payload typing and optional cancellation reason.
- Add `frontend/src/lib/weeklyPlanGrid.ts` and `frontend/tests/weeklyPlanGrid.test.ts`: paste parsing, normalization, date reconciliation, and selection/pagination helpers.
- Modify `frontend/src/pages/production/WeeklyPlanFormPage.tsx`: daily grid, picker search/group/bulk selection/pagination, keyboard navigation, paste, period confirmation, full-state calculations, new route.
- Modify `frontend/src/App.tsx`: `/production/weekly-plan/new` and legacy `/create` alias.
- Modify `frontend/src/pages/production/WeeklyPlanListPage.tsx`: active/history filter, optional reason, Released badge, new route.
- Modify `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`: accumulated duration displays in hours to two decimals; Cycle Time remains seconds per piece.
- Modify focused frontend tests and `frontend/src/styles/pages.css` only if existing styles cannot support the grid accessibly.
- Update `NEXT-STEP.md`, `PROGRESS.md`, `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-AUDIT.md`; add `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.

## Task 1: Daily demand contract and safety tests

**Files:**
- Modify: `backend/src/lib/weeklyPlan.ts`
- Test: `backend/tests/unit/weeklyPlan.test.ts`

**Interfaces:**
- Preserve legacy line shape `{ partNumber, customerCollectQty }`.
- Add daily line shape `{ partNumber, days: { collectDate, customerCollectQty }[] }`.
- Add a pure exported helper that maps validated daily values to derived line totals and daily `DistributedDay` fields using packaging quantity.

- [x] Add failing tests for legacy positive weekly totals, full daily dates including explicit zero, all-zero-plan rejection, missing/duplicate/out-of-period dates, and negative/fractional daily quantities.
- [x] Run focused test; confirm new assertions fail because `mapDailyCollectQuantities` export is missing.
- [x] Implement union-compatible Zod input validation and the pure daily mapping helper. Validate uniqueness of Part Numbers and dates in schema; calendar-specific completeness remains in route.
- [x] Run focused test and backend unit suite; confirm pass.

## Task 2: Safe API persistence and compatibility

**Files:**
- Modify: `backend/src/routes/weeklyPlan.ts`
- Modify: `backend/src/lib/weeklyPlan.ts`
- Test: `backend/tests/unit/weeklyPlan.test.ts`
- Test: `backend/tests/db/weeklyPlan.test.ts`

**Interfaces:**
- POST/PATCH continue accepting legacy weekly totals; daily shape is additive.
- Daily values must cover each working collect date exactly once.
- Update remains Admin-only and Draft-only. Reject update when existing days have non-null `allocationStatus`, `releaseKey`, or `releasedAt`.
- Cancel reason becomes optional; actor name and timestamp remain written.

- [x] Add guarded integration tests for exact per-date quantities, explicit zero rows, derived totals, legacy even distribution, optional cancellation reason, and refusing to edit a Draft with persisted allocation/release fields.
- [x] Run guarded database preflight; it stopped before connection because `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL` are unset. DB tests were not run.
- [x] Implement daily create/update rows with server-derived `plannedKanban`, `partialPcs`, and `cumulativeQty`; preserve transaction rollback and Stage 4 guard behavior.
- [x] Set omitted list status to `status: { not: 'cancelled' }`; preserve explicit status filter behavior.
- [x] Run 323 backend unit tests and backend typecheck. Production DB untouched.

## Task 3: Pure grid interaction helpers

**Files:**
- Add: `frontend/src/lib/weeklyPlanGrid.ts`
- Add: `frontend/tests/weeklyPlanGrid.test.ts`

**Interfaces:**
- Export helpers for input normalization, rectangular TSV parsing/validation, date-value reconciliation, page selection, and completeness detection.
- Blank input remains `''`; `0` remains explicit numeric zero.

- [x] Add failing tests for leading-zero normalization, blank-vs-zero, correction/clear, TSV row/column shape, malformed values, out-of-bounds paste, period date retention/removal detection, and selection retention across pages.
- [x] Run `npm test -- --test-name-pattern "weekly plan grid"` in `frontend`; confirmed the new module was missing. The package script did not filter existing tests, so focused verification used the direct test path.
- [x] Implement only the pure helpers required by the grid.
- [x] Run focused frontend tests; all 7 passed. Frontend typecheck passed.

## Task 4: Date-specific Qty Collect form

**Files:**
- Modify: `frontend/src/pages/production/WeeklyPlanFormPage.tsx`
- Modify: `frontend/src/types/index.ts`
- Modify: `frontend/src/lib/weeklyPlanApi.ts`
- Modify: `frontend/tests/weeklyPlanFormDialog.test.ts`
- Test: `frontend/tests/weeklyPlanGrid.test.ts`
- Modify: `frontend/src/styles/pages.css` only if needed for accessible grid scrolling.

**Interfaces:**
- Form state stores per-date strings, including blank strings, and derives totals only from valid explicit values.
- Save submits complete daily `days` payloads; blank cells disable save and never serialize as zero.
- Keep all selected rows in source state regardless of current search/group/page.

- [x] Add failing source/interaction tests for edit loading from saved day rows, all-cell completeness, date-change confirmation, TSV paste, keyboard navigation, bulk select, 50-row pagination, and calculations from all selected rows.
- [x] Run focused frontend tests; 3 new form assertions failed before implementation.
- [x] Implement searchable/grouped Part picker with bulk selection and pagination; preserve eligible-part and Admin-only rules.
- [x] Implement accessible named/focusable grid region, row/date headers, native Tab navigation, keyboard movement, and atomic rectangular Excel paste.
- [x] Confirm before applying a period change that removes entered values; cancel retains period and all values.
- [x] Load edit values by stored collect date; do not redistribute saved daily values.
- [x] Run focused frontend tests, full frontend suite (280 passed), and frontend typecheck.

## Task 5: Routes, list/history, and cancellation UX

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/pages/production/WeeklyPlanListPage.tsx`
- Modify: `frontend/src/lib/weeklyPlanApi.ts`
- Modify: `frontend/src/types/index.ts`
- Modify: `frontend/tests/weeklyPlanFormDialog.test.ts`
- Modify: `frontend/tests/weeklyPlanStage4Phase6.test.ts`

- [x] Add tests that `/new` renders the form, `/create` remains a working alias, default list excludes only cancelled, and explicit history shows cancelled.
- [x] Add tests that approved plans with released day rows stay in default list and show Released while plan status remains `approved`.
- [x] Implement list `Active`/`Cancelled history` filter and show Released from day-level `releaseKey`/`releasedAt`.
- [x] Replace mandatory reason prompt with confirmation; send no reason when omitted.
- [x] Run focused tests, full frontend suite (284 passed), and frontend typecheck.

## Task 6: Duration presentation

**Files:**
- Modify: `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`
- Test: focused weekly-plan detail test or add `frontend/tests/weeklyPlanDuration.test.ts`.

- [x] Add failing assertions for minute-to-hour formatting at summary, daily, and line accumulation displays.
- [x] Implement presentation-only conversion to two-decimal hours; API values, stored minutes, and Cycle Time seconds remain unchanged.
- [x] Run focused tests, full frontend suite (286 passed), and frontend typecheck.

## Task 7: Verification and required evidence

**Files:**
- Update: `NEXT-STEP.md`
- Update: `PROGRESS.md`
- Update: `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-AUDIT.md`
- Add: `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`

- [x] Run backend unit tests (323), frontend tests (286), backend/frontend typechecks, and builds. Guarded DB preflight stopped before connection because its required environment is unset; DB tests were not run.
- [x] Inspect active API read-only: health GET returned 200; Weekly Plan GET returned 401 without authentication. No write endpoint was called.
- [ ] Inspect the active frontend and capture list/history/create-grid/keyboard/scroll/detail evidence. Configured port 5173 refused connection; DOMShell rejected the current origin. No screenshot or responsive check was captured.
- [x] Update the required project documents with exact test results, evidence limits, constraints, and remaining work.
- [x] Verify this plan adds no schema/migration change, DB write, Stage 4 gate change, commit, or push. Pre-existing unrelated workspace changes remain untouched.

