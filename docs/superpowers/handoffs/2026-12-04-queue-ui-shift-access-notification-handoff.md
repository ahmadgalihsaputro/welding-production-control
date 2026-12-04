# Queue UI, Shift Resolution, Access & Notification Handoff

**Commit:** Local (on top of `d10e4c5`)  
**Date:** 2026-12-04  
**Scope:** Card layout, cross-role queue visibility, Bell scan notifications, shift semantics, Store Assy stock-in verification.

---

## Summary of Changes

### 1. Shift Resolver Rewritten (`backend/src/lib/collectShift.ts` + tests)
- **Fixed Jakarta windows:** Shift 1 = 07:30:00–20:30:00, Shift 2 = 20:30:00–07:30:00 (next day).
- **Source of truth:** Only `KanbanScanEvent.createdAt` in `Asia/Jakarta` decides the shift. No browser clock, no user shift assignment, no login time, no print-button time.
- **Target mapping (calendar date = scan calendar date):**
  - Shift 1 scan → `targetShift = 2`, `targetDate = scan date`
  - Shift 2 scan → `targetShift = 1`, `targetDate = scan date`
- **DB `ShiftConfig`** only gates whether a shift is active; its start/end fields are ignored for boundary calculation.
- **Removed:** `options.sourceShift` override, production-calendar dependency from shift mapping, shift-handover gate from collect scan path.
- **Tests:** 07:29:59→2, 07:30:00→1, 20:29:59→1, 20:30:00→2, 00:00:00→2, next-day 07:29:59→2. Shift 2 after midnight targets Shift 1 on same scan calendar date.

### 2. Scan Flow Cleanup (`backend/src/lib/scan.ts`)
- Removed shift-handover activation gate and assigned-shift override.
- Stored `sourceShift`, `targetShift`, `targetDate` on `KanbanScanEvent` and `QueueItem`.
- `createCollectScan` replay returns stored `sourceShift`/`targetShift`/`collectDate`.
- Unused imports (`productionCalendar`, `userShift`) removed.

### 3. Queue Access (`backend/src/lib/queueAccess.ts`)
- `visibleQueueItems` now includes `management` as read-only viewer (returns all items).
- `authorizePrint` / `authorizeQueueMutation` still deny `management`.
- API (`/production/queue`) + SSE (`/scan/events` via `canReceiveQueueEvent`) now aligned.

### 4. SSE & Scan Notifications (`backend/src/lib/scanEvents.ts`, `backend/src/routes/scan.ts`)
- New `canReceiveScanEvent(role)` — only `admin` and `leader` receive scan SSE frames.
- `canReceiveQueueEvent` already allowed `management`; no change needed.
- Scan events now carry `sourceShift`, `targetShift`, `collectDate`, `line` for Bell display.

### 5. Frontend QueueContext (`frontend/src/contexts/QueueContext.tsx`)
- Loads and subscribes to SSE for `management` role.
- Removed `sourceShift` from frontend scan payload (`addFromScan`).
- Removed `useShiftConfig` dependency.
- Dispatches `wpc:scan-notification` for Admin/Leader only (via `canShowScanNotification`).

### 6. AppShell (`frontend/src/components/layout/AppShell.tsx`)
- **Removed** scan success toast block (`wpc:scan-notification` listener, `mergeScanNotifications`, `describeScanNotification`, `scanNotificationId`, `useToast`).
- Keeps only `danger` tone feedback (scan errors).

### 7. Topbar Bell (`frontend/src/components/layout/Topbar.tsx`)
- New scan notification state: per-account localStorage (`wpc.scan-notifications.v1:<userId>`, `wpc.notifications.read.v2:<userId>`).
- Merges scan notifications with `mergeScanNotification` (stable ID dedupe, newest first, cap 50).
- Ignores `source === 'snapshot'` replay frames.
- Unread red dot persists while any unread scan or stock alert exists.
- Mark All Read merges stock + scan read state into one key.
- Dropdown shows both scan and stock notifications; no auto toast/popup/banner.

### 8. Production Queue Page (`frontend/src/pages/production/ProductionQueuePage.tsx`)
- **Operator queue:** Removed `item.targetShift === activeShift` filter. Operator Assy sees all unfinished Assy items for Shift 1 and 2.
- **Management:** Reads full operational queue (read-only), `isManagement` flag added.
- **Grouping key** includes `sourceShift`.
- **Card labels:** "Scan Shift X → Produksi Shift Y · YYYY-MM-DD" (both shifts shown separately).
- **Print button:** Requires `group.targetShift` (allocation gate unchanged).
- **Card CSS:** `height: 100%`, `flex-direction: column`, `margin-top: auto` on actions footer → print button pinned bottom, equal card heights.

### 9. Label Print (`backend/src/routes/production.ts`)
- `buildQueueLabel` now uses `item.sourceShift` (work/scan shift) for the label `shift` field.
- `targetShift` stays in queue UI only.

### 10. Navigation (`frontend/src/data/navigation.ts`)
- `management` added to `assyQueueRoles` and `subAssyQueueRoles` → Management can open queue pages.

### 11. New Tests
- `backend/tests/collectShift.test.ts` — rewritten for fixed windows.
- `backend/tests/shiftHandover.test.ts` — rewritten (no handover gate).
- `backend/tests/scanEvents.test.ts` — `canReceiveScanEvent` test.
- `backend/tests/queueLabelPrint.test.ts` — label uses `sourceShift`.
- `frontend/tests/scanNotifications.test.ts` — notification helpers (dedupe, cap, stable ID, body text).
- `frontend/tests/queueVisibilityShiftUi.test.ts` — operator not filtered by targetShift, management read-only, card CSS, Bell integration, AppShell no toast.
- `frontend/tests/globalScanReceiver.test.ts` — updated assertion.
- `frontend/tests/leaderQueue.test.ts` — rewritten for new shift display.

### 12. Stock-In Verification (Existing, No Changes)
- `finalizeQueuePrint` in `backend/src/lib/queuePrint.ts` runs conditional `queuePrintJob.updateMany` (spooled only once) then `applyStockMovement` with ref `PRINT:<jobId>`.
- One label = one stock increment; replay/retry/concurrent no double stock.
- Legacy print guard rejects items with existing `QueuePrintJob` (409).
- `unknown` spool state never auto-stocks; remains manual.

---

## Verification Checklist (All Pass)

| Check | Status |
|-------|--------|
| Backend tests (279) | ✅ Pass |
| Frontend tests (187) | ✅ Pass |
| Backend typecheck (`tsc --noEmit`) | ✅ Pass |
| Frontend typecheck (`tsc --noEmit`) | ✅ Pass |
| Frontend build (`vite build`) | ✅ Pass |
| `prisma validate` | ✅ Valid |
| `prisma migrate status` | ✅ Up to date (no DB changes) |
| `git diff --check` (with `core.whitespace=cr-at-eol`) | ✅ Clean |
| `git status` | ✅ Working tree clean except new test file |

---

## Files Modified

**Backend (12):**
- `src/lib/collectShift.ts` — rewritten
- `src/lib/scan.ts` — removed handover gate, stored shift fields
- `src/lib/scanProcess.ts` — added `sourceShift` to return types
- `src/lib/scanEvents.ts` — `canReceiveScanEvent`, event shape
- `src/lib/queueAccess.ts` — `management` visible read-only
- `src/routes/production.ts` — label uses `sourceShift`
- `src/routes/scan.ts` — scan SSE gated by `canReceiveScanEvent`
- `tests/collectShift.test.ts` — rewritten
- `tests/shiftHandover.test.ts` — rewritten
- `tests/scanEvents.test.ts` — new test
- `tests/queueLabelPrint.test.ts` — label assertion
- `tests/queueAccess.test.ts` — management test

**Frontend (13):**
- `src/contexts/QueueContext.tsx` — management SSE, no sourceShift payload
- `src/components/layout/AppShell.tsx` — removed scan toast
- `src/components/layout/Topbar.tsx` — Bell scan notifications
- `src/pages/production/ProductionQueuePage.tsx` — operator filter removed, shift labels, card grouping
- `src/styles/pages.css` — card flex height, pinned actions
- `src/data/navigation.ts` — management queue access
- `src/lib/scanNotifications.ts` — new notification helpers
- `tests/scanNotifications.test.ts` — new
- `tests/queueVisibilityShiftUi.test.ts` — new
- `tests/globalScanReceiver.test.ts` — updated
- `tests/leaderQueue.test.ts` — rewritten
- `src/types/index.ts` — already had `sourceShift`
- `src/hooks/useGlobalScanReceiver.ts` — unchanged (danger feedback only)

---

## Next Steps / Open Items

1. **Physical verification:** Epson L360 spooler + scanner hardware test (requires device).
2. **Unknown spool reconciliation:** Still manual; no automatic recovery.
3. **Management menu visibility:** Queue links now accessible; verify UI expectations.
4. **No push to remote** — local commit only after this handoff.

---

## Commit Message (for local commit)

```
feat: queue UI cards, shift resolution, cross-role access, Bell scan notices

- Rewrite collectShift to fixed Jakarta windows (07:30/20:30), target date = scan calendar date
- Remove handover gate and assigned-shift override from collect scan path
- Management sees operational queue read-only; Operator Assy sees all unfinished items
- Bell/Topbar now shows scan notifications (Admin/Leader only), per-account unread state
- AppShell scan success toast removed; only danger feedback remains
- Queue cards: uniform height, pinned print action, scan shift + target shift labels
- Label print uses stored sourceShift (work shift), target shift stays in queue UI
- All 279 backend + 187 frontend tests pass; typechecks, build, prisma validate clean
```