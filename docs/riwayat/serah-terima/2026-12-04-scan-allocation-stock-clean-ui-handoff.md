# Scan, allocation, direct print, and clean UI handoff (2026-12-04)

## Scope completed

### Scan notifications (Admin + Leader)
- Reused the existing scan SSE stream in `QueueContext`.
- Admin and Leader sessions dispatch `wpc:scan-notification` for committed scan frames only.
- `AppShell` shows a short info toast (2500 ms), ignores snapshot frames, dedupes by stable id (`requestCode`, then part/destination/shift), and caps the dedupe set at 200 entries.
- Bursts arriving within 300 ms merge into one summary toast instead of stacking.
- Collect and Supply messages include part number, line, and target shift when available.

### Allocation from real queue sources
- Added `POST /production/queue/:id/allocate` for Admin and Leader.
- The endpoint updates the existing `QueueItem` only when `targetShift` is still `null` and the item is not complete.
- Conditional `updateMany` prevents two Admins from allocating the same item twice.
- Already allocated items return 409 and are never duplicated.
- Allocation writes an audit row and publishes an `updated` queue event.
- Admin Allocation page now separates:
  - scanned `QueueItem` rows without `targetShift`
  - legacy `ProductionRequest` rows
- Scanned rows are allocated in place. Legacy requests keep the existing allocation path.
- Supplier scans remain in the Supplier queue (`MaterialRequest`); they are not moved into the production allocation list.

### Auto shift rules
- No rule changes. `resolveCollectTargetShift()` remains the single resolver.
- Existing behavioral tests cover shift 1 to shift 2 same day, shift 2 to shift 1 next production day, midnight/overnight, break/overtime, invalid or ambiguous configurations, assigned shift precedence, holidays, and handover gating.

### Direct print to Stock In
- Added `finalizeQueuePrint()` in `backend/src/lib/queuePrint.ts`.
- Stock In is recorded only after the Windows Spooler call succeeds and finalization commits.
- Finalization is atomic for:
  - conditional `QueuePrintJob` transition to `spooled`
  - `QueueItem.printedQty` / `printedKanbans` / `printStatus`
  - `Store In` stock movement
  - audit row
- Ledger reference is stable: `PRINT:<QueuePrintJob.id>`.
- Replays and concurrent finalizations fail before stock movement, so stock cannot be added twice.
- A failed stock movement rolls back the finalization. The item and job are marked `unknown`, not retried with automatic stock.
- Partial prints add stock only for the labels that succeeded. Fully printed items leave the active queue through the existing `printStatus: printed` filter.
- Legacy `POST /production/queue/:id/print` now refuses items that already have a `QueuePrintJob`, preventing double stock through the old and direct paths.

### Clean UI
Removed permanent generic banners and long helper copy, and shortened repetitive subtitles on:
- Dashboard, Production Schedule, Assy/Sub Assy queue, Production Allocation, Supplier Queue, Production, Inventory, Master Data, Reports, User Management, Device Management, Settings.
- Generic "Terhubung database" badges were removed from master-data forms.
- Removed duplicate model-stock note, permanent scan/allocation explainers, and prototype-only shift explanations.
- Kept actionable errors, permission warnings, demo-data warnings, unknown-print warnings, and useful empty states.

## Verification

- Backend tests: `277/277` pass.
- Frontend tests: `182/182` pass.
- Backend typecheck: pass.
- Frontend typecheck: pass.
- Frontend production build: pass.
- `prisma validate`: schema valid.
- `prisma migrate status`: database schema up to date, no reset run.
- `git diff --check`: pass.

New tests:
- `backend/tests/queueAllocation.test.ts`
- `backend/tests/queueAllocationRoute.test.ts`
- `backend/tests/queuePrintFinalize.test.ts`
- `frontend/tests/queueAllocation.test.ts`
- `frontend/tests/scanNotifications.test.ts`

## Not done / operational notes
- Physical Epson L360 print and scan testing still needs the device and operator.
- A print job left in `unknown` has no automatic reconciliation and must be checked manually before retrying. This is intentional to avoid double stock.
- No database reset, history deletion, migration edit, schema switch, or push was performed.
- Changes are committed locally only. Remote update remains with the user.
