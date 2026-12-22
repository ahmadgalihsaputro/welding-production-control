# Weekly Plan Qty Collect UX Design

Date: 2026-12-17

## Intent

Improve the existing Weekly Plan form so users enter customer collect quantities by Part Number and collect date. The existing Qty Collect workflow is the intended Collect Actual workflow.

## Goals

- Keep the existing Weekly Plan pages, models, endpoints, and authorization.
- Let users enter, edit, clear, and correct daily quantities without treating blank as zero.
- Keep explicit zero values distinct from blank cells.
- Support keyboard navigation and safe rectangular paste from Excel.
- Keep selected parts and daily quantities intact across date changes and edits.
- Support plans with about 33 production lines and 300+ Part Numbers without dropping calculation inputs.
- Keep cancelled plans out of the default active list while retaining detail/history access.
- Simplify Draft cancellation while recording actor and timestamp.
- Show accumulated durations in hours to two decimals; keep Cycle Time in seconds per piece.
- Preserve A-02, A-04, A-06, A-08, live `ProductionPart.cycleTime`, the provisional Cycle Time readiness gate, ShiftConfig, and ProductionCalendar rules.

## Non-goals

- No separate Collect Actual page, model, API, or transaction lifecycle.
- No database schema changes or migration.
- No change to calculation semantics, Stage 4 activation, persistence, approval, or release gates.
- No hard deletion of Weekly Plans.
- No change to approved or released plan cancellation controls.

## Approaches

1. **Extend the current Weekly Plan form and existing daily plan rows — selected.** Use existing `WeeklyProductionPlanDay` data for editable per-date quantities. Extend the existing create/update payload compatibly. This meets daily entry and preserves the current workflow without a migration.
2. **Keep weekly totals and even distribution.** Smallest code change, but users cannot control quantities by collect date and edits can overwrite intended daily values.
3. **Build a separate Collect Actual workflow.** Could model a distinct actual-entry lifecycle, but the user explicitly rejected a separate workflow, new model, and new API.

## Proposed behavior

### Qty Collect grid

- Present one row per selected Part Number and one quantity cell per working collect date in the selected period.
- Keep a daily cell as an empty string until the user enters a value. Preserve typed text while editing; normalize valid integers on blur so leading zeros do not persist.
- Treat a blank cell as omitted. Treat an explicitly entered `0` as a real day value.
- Allow clearing or correcting a cell. A blank paste cell clears its corresponding destination cell.
- Support Tab and Shift+Tab through native inputs. Support rectangular tab/newline paste from the focused quantity cell.
- Validate paste atomically: accept only blank cells or non-negative integers, reject malformed or out-of-grid ranges, and never silently truncate.
- Retain a searchable Part Number picker and add a bulk selection path for large catalogs. Filtering must not remove or omit selected quantities from the plan payload or calculation.
- Keep all selected rows represented in state, including rows outside the current search filter.
- Reconcile daily values by date when the period changes: retain matching dates and leave newly added dates blank.
- Before applying a period change that removes a date containing any entered value, ask for confirmation. Cancel keeps the prior period and values.
- Load edit values from stored `WeeklyProductionPlanDay` rows. Do not redistribute the weekly total over saved dates.
- Keep legacy weekly-total API payloads supported. For new per-date payloads, derive line total and Kanban totals server-side from submitted day values.
- Require an explicit non-negative integer in every working-date cell before save. Never serialize or calculate a blank as zero.
- Store every Part Number/working-date pair as a `WeeklyProductionPlanDay`, including explicit zero quantities. Require at least one positive quantity in the whole plan; allow zero-total rows when another row carries positive demand.
- Reject daily payloads with missing, duplicate, out-of-period, or non-working dates.
- Block edits when a Draft already has persisted allocation or release fields. The shared day model contains both demand fields and Stage 4 allocation/release fields; do not erase or rewrite persisted Stage 4 data.
- The day model is suitable for daily collect demand: `customerCollectQty`, `plannedKanban`, `partialPcs`, and `cumulativeQty` hold demand-derived values. Stage 4 columns are separate. Keep one row per Part Number/date so official calculations receive explicit zero as well as positive demand.

### Plan list, routing, and cancellation

- Add `/production/weekly-plan/new` and route the create button there. Keep `/production/weekly-plan/create` working as a legacy alias.
- Keep WPP number as visible plan identity.
- Make the default list show every non-cancelled plan, including approved plans whose day rows are Released. Keep cancelled plans available through an explicit history/status filter and direct detail access.
- A released plan remains plan status `approved`; detect release from day-level `releaseKey`/`releasedAt` and display Released without inventing a new lifecycle state.
- Keep cancellation as a status change, never a hard delete. Draft cancellation may omit `reason`; keep the existing nullable `cancelReason`, `cancelledByName`, and `cancelledAt` audit fields.
- Replace the mandatory reason prompt with the existing confirmation pattern. The backend continues to require Admin and Draft status.
- Do not alter cancellation controls or lifecycle rules for approved or released plans.

### Calculations and responsive layout

- Convert displayed accumulated minute values to hours at the presentation layer and format to two decimals. Do not change stored or calculated units.
- Keep Cycle Time labels and values in seconds per piece.
- Keep wide Part Number/date grids inside a horizontally scrollable, keyboard-focusable region with an accessible name and semantic table headers.
- Handle 33 production lines and 300+ Part Numbers with search, grouping, bulk selection, and pagination; keep keyboard navigation and rectangular Excel paste. Pagination/filtering must never remove selected values from saved or calculated plan state.
- Preserve values for all selected rows when filtering or editing; calculations use the complete plan state.

## Constraints

- Use the primary workspace only: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Never use trial schemas, worktrees, branches, ports, or temporary probe scripts. Do not change `DATABASE_URL`.
- Browser inspection is read-only. No production plan save, cancel, calculation request, persistence, approval, release, or config change.
- Database tests may use only guarded `wpc_test_20261212`; otherwise use mocks/unit tests.
- Do not commit or push.

## Audit evidence and limits

- Read-only browser inspection at `http://localhost:5174/production/weekly-plan` confirmed the live list, create form, and WPP detail route.
- DOMShell captured list, create-form, and detail screenshots in tool output. No named image files were saved.
- Responsive source inspection found 640px and 900px breakpoints, horizontal overflow wrappers, and a 640px tab scroller. Weekly Plan tables currently lack focusable named scroll regions.
- DOMShell provides no viewport override. Compact-width behavior was inspected from CSS, not visually verified at mobile viewport sizes.
- Source inspection found that the current form accepts only a weekly total and evenly distributes it. Edit initialization loads daily rows, but the period recalculation effect redistributes that total, so edits can lose the stored date mapping.
- `WeeklyProductionPlanDay` already stores one row per line/date with integer collect demand and derived Kanban values. Separate nullable Stage 4 allocation/release fields share the row. Calculation reads each day quantity; release reads persisted allocation and release fields.
- Existing Draft edits delete all day rows. Because allocations may be persisted while a plan remains Draft, the update endpoint must reject edits once any day has `allocationStatus`, `releaseKey`, or `releasedAt`; otherwise it would erase Stage 4 records.
- New daily payloads must provide every working date explicitly, including zero. This avoids the current calculator interpreting missing day rows as absent/zero demand. Legacy weekly-total clients continue using even distribution.
- Draft cancellation currently requires a 10-character reason in the prompt and API schema. The database reason field is nullable; actor and timestamp fields are separate.
- Current route access tests restrict Weekly Plan pages to Admin. Preserve that existing authorization.

## Verification plan

- Add focused unit tests for blank-vs-explicit-zero save validation, leading-zero normalization, correction/clear, keyboard movement, valid and invalid TSV paste, confirmed period changes, and large-list selection/state retention.
- Add backend tests for legacy-total compatibility, complete explicit-day validation, persisted allocation edit protection, derived totals, and optional Draft reason.
- Run backend/frontend tests, typechecks, and builds. Run guarded DB tests only when their preflight identifies `wpc_test_20261212`.
- Verify responsive layout and screenshots in the browser at available viewport sizes without submitting or mutating production data.
- Update `NEXT-STEP.md`, `PROGRESS.md`, `docs/superpowers/handoffs/WPC-WEEKLY-SCHEDULE-AUDIT.md`, and add `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md` after implementation and verification.

## Approval

Approved by the user on 2026-12-17, including the five added constraints in this document. Implementation must preserve the existing schema and Stage 4 activation gate.
