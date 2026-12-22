# Weekly Plan Qty Collect UX Improvements

Date: 2026-12-17

## Delivered

- Added date-specific Qty Collect to the existing Weekly Plan form and daily plan rows.
- Kept blank distinct from explicit zero; save requires a value for every working date and the plan must contain positive demand.
- Preserved daily values by date during edits and period changes. Confirm before a period change removes entered values.
- Added searchable/grouped/bulk/paginated part selection, keyboard navigation, and atomic rectangular Excel paste for large catalogs.
- Kept `/production/weekly-plan/create` as an alias and added `/production/weekly-plan/new`.
- Default list includes every non-cancelled plan. Cancelled plans remain available through history; released days show Released without changing plan status.
- Draft cancellation reason is optional. Existing actor and timestamp audit fields remain.
- Displayed accumulated durations in hours to two decimals. Cycle Time remains seconds per piece.

## Compatibility and safety

- Reused `WeeklyProductionPlanDay`; no schema change or migration.
- Kept legacy weekly-total API payloads and current authorization.
- Preserved A-02/A-04/A-06/A-08, live Cycle Time, readiness, ShiftConfig, ProductionCalendar, and Stage 4 gates.
- No production DB writes, configuration edits, Stage 4 activation, commit, or push.

## Verification

- Backend unit tests: **323 passed, 0 failed**.
- Frontend tests: **286 passed, 0 failed**.
- Backend and frontend typechecks passed.
- Backend and frontend builds passed.
- Frontend build emitted a mixed static/dynamic import warning for `frontend/src/lib/weeklyPlanApi.ts`; build completed successfully.
- Guarded DB preflight stopped before database connection because `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL` are unset. DB tests were not run.

## Live read-only checks and limits

- `GET http://127.0.0.1:4000/api/health`: **200**, `{"status":"ok","service":"wpc-backend"}`.
- `GET http://127.0.0.1:4000/api/weekly-plan`: **401**, authentication required. No authenticated API data was read.
- `GET http://127.0.0.1:5173/`: connection refused. Configured frontend was unavailable.
- DOMShell was connected, but browser operations failed because its origin allow-list rejected `chatgpt.com`; allowed domains were `localhost` and `127.0.0.1`.
- No browser screenshots, list/history/create-grid/detail visual checks, keyboard/scroll inspection, or viewport-size checks were captured.
- Browser UAT remains outstanding. Re-run it when the configured frontend and an authenticated browser session are available.
