# Weekly Plan Historical Qty Collect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve saved Qty Collect per date when editing non-quantity Weekly Plan fields.

**Architecture:** Keep the current daily API payload. Add small frontend helpers to restore persisted daily data and reconcile date changes; preserve automatic distribution only for new legacy drafts and explicit weekly-quantity edits.

**Tech Stack:** Existing React, TypeScript, Node test runner, `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-18-weekly-plan-historical-qty-design.md`

## Global Constraints

- Preserve all `allowScripts` edits and Prioritas 1 changes.
- Do not change backend/API contracts, schema, Master Data, Cycle Time, packaging, or Stage 4 gate.
- Do not access office database, persist calculation previews, approve, release, commit, or push.
- Keep blank distinct from explicit zero; keep auto-distribution for new drafts and explicit quantity edits.

## Review Focus

- Notes-only edit must preserve `100/72`; test helper restoring persisted daily values.
- Editing non-quantity fields must keep API payload daily totals unchanged; test payload mapping remains per-date.
- New/legacy draft must retain equal distribution; test empty-day legacy fallback and current `distributeDays`.
- Added dates must not move prior quantities; test retained-date mapping and zero new dates.
- Removed nonzero dates must be visible and not silently reallocated; test removed date and PCS reporting.

---

### Task 1: Preserve and reconcile saved daily Qty Collect

**Files:**
- Modify: `frontend/src/lib/weeklyPlanLib.ts`
- Create: `frontend/src/lib/weeklyPlanFormState.ts`
- Modify: `frontend/src/pages/production/WeeklyPlanFormPage.tsx`
- Test: `frontend/tests/weeklyPlanHistoricalQty.test.ts`
- Test: `frontend/tests/weeklyPlanFormFlow.test.ts`

**Interfaces:**
- Produce `restoreDistributedDays(savedDays, totalQty, dates, qtyPerKanban): DistributedDay[]`. Preserve saved daily quantities when present; use `distributeDays` only when no saved daily rows exist.
- Produce `reconcileDistributedDays(previousDays, nextDates, qtyPerKanban): { distributedDays: DistributedDay[]; removedDays: DistributedDay[] }`. Keep intersecting dates, initialize new dates to zero, and return removed nonzero dates with their values.
- Produce `toDailyPlanLines(lines, dates): { partNumber: string; days: { collectDate: string; customerCollectQty: number }[] }[]` so form submission maps the exact retained values by date.
- Produce `hasCompleteWeeklyTotals(lines): boolean` so blank totals remain invalid while explicit `"0"` remains complete.
- Produce `hasWeeklyQuantityChanged(previous, next): boolean` so blur-only formatting does not redistribute numerically unchanged demand.
- Produce `weeklyPlanFormReducer(state, action)` so line quantities and removed-date warnings update atomically; invalid date drafts leave both unchanged.
- Produce `runSaveAfterQtyLossConfirmation(removedByPart, confirm, save)` so PATCH/create cannot run before explicit confirmation.
- Produce `weeklyQtyFromSavedDays(days, legacyTotal)` so a present daily-row list, including all-zero rows, wins; no rows use legacy total.

- [x] **Step 1: Write failing tests** for restoring `100/72`, explicit zero versus blank, empty-day legacy fallback, retained/new/removed dates, sum conservation, exact date-keyed payloads, and semantic quantity-change detection.
- [x] **Step 2: Run targeted test** with `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanHistoricalQty.test.ts`; confirm failure before helper implementation.
- [x] **Step 3: Implement helpers** in `frontend/src/lib/weeklyPlanLib.ts` and `frontend/src/lib/weeklyPlanFormState.ts`; calculate Kanban, remainder, and cumulative fields from preserved daily PCS.
- [x] **Step 4: Run targeted test** and confirm helper and reducer tests pass.
- [x] **Step 5: Update edit form** to restore saved `line.days`; reconcile valid date changes by date; retain state for invalid date drafts; and warn about removed quantities.
- [x] **Step 6: Wire reducer and confirmation into save; confirm before PATCH; support cancel rollback; preserve legacy totals without day rows.**
- [x] **Step 7: Run targeted frontend tests** for historical Qty Collect, form-flow integration, weekly-plan form, grid, and workspace.
- [ ] **Step 8: Run full verification:** backend and frontend tests; backend and frontend typecheck/build; `git diff --check`. Confirm Prioritas 1 backlog/dual-shift tests still pass.

No commit or push step: user explicitly prohibited both.
