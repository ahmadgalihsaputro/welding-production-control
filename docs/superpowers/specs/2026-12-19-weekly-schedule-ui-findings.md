# Weekly Schedule UI Findings (2026-12-19)

## Fixed
- `WeeklyPlanDetailPage.tsx`: removed old demand-equality invariant UI (`planned + backlog = demand` / `invariantDaily`/`invariantPlanned`). Added plain explanation: overproduction allowed (finished stock); shortfall topped up to Shift 1 last workday.
- `dailyAllocationView.ts`: removed old invariant booleans; kept display-only day join math.
- `WeeklyPlanDetailPage.tsx`: cleaned noisy/technical copy. Raw warning codes translated (`NON_WORKING_DAY`, `NO_ACTIVE_SHIFT`, `OVERLOAD`, `CYCLE_TIME_MISSING`, `PACKAGING_MISSING`). Raw status badges in overload/release preview now use labels. Removed A-02/A-06/A-08 text from gate tooltip/callout while keeping gate closed. Approval success notice simplified.
- `approvalReleaseView.ts`: readiness now separates production prerequisites from the Stage 4 system gate, deduplicates readiness summaries, and translates allocation warnings.
- `WeeklyPlanDetailPage.tsx`: hides locked Stage 4 tabs, preserves saved allocations as read-only history, removes unsupported partial-box UI, and uses packaging per PN in release preview.
- `WeeklyPlanFormPage.tsx`: labels the form preview as Qty Collect distribution, not a shift schedule.
- `Callout.tsx`: supports explicit announcement roles; readiness and system-gate notices use polite `status` semantics, while danger alerts retain their existing behavior.
- `WeeklyPlanListPage.tsx`: `window.confirm` replaced with styled `useConfirmation()` (`tone: danger`, keeps "Rencana tetap tersimpan di History"). Status filter label `History dibatalkan` -> `Dibatalkan`.
- `WeeklyPlanFormPage.tsx`: removes technical algorithm hints, labels the form preview as Qty Collect distribution, and shows Master Data badges as `OK/Kurang`.
- `navigation.ts`: group label aligned (`Weekly Production Plan`/mixed child -> `Rencana Mingguan` / `Daftar Rencana`), added `Kalender Produksi` settings item for admin, `findGroupByPath` now matches detail routes (`/production/weekly-plan/:id`) so sidebar group opens/activates.

## Menu audit (not changed)
- Role coverage remains intentional but mixed: `Rencana Collect` admin/leader; `Antrian Assy` excludes `operator_sub_assy`; `Antrian Sub Assy` excludes `operator_assy`; Weekly Plan/Work Area/Cycle Time/Shift/Kanban admin-only.
- `Sidebar.tsx` active/open logic already uses `findGroupByPath`; detail-route fix done in `navigation.ts`.
- No other `window.confirm` in `frontend/src`.

## Verification
- Backend: `npm test` 359/359 pass, `npm run typecheck` pass, `npm run build` pass.
- Frontend: `npm test` 335/335 pass, `npm run typecheck` pass, `npm run build` pass.
- DB read-only check remains blocked: `127.0.0.1:5433 - no response`. Browser/UAT was not run.

## Constraints kept
- `STAGE4_PERSIST_ACTIVATED = false` unchanged.
- No production DB/Master Data edit. No Stage 4 activation. No git stage/commit/push/merge/rebase.
- Existing worktree changes preserved.
