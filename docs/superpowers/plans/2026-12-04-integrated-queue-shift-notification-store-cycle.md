# WPC Integrated Fix: Queue, Card UI, Access, Shift, Notification, Store Inventory Cycle

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix card UI symmetry, cross-role queue visibility (Operator Assy sees all Assy), shift semantics (backend KanbanScanEvent.createdAt as source of truth), Bell notifications for scans, and Store Assy inventory cycle (Store In on print, Store Out on collect scan).

**Architecture:** 
- Backend: Fix queue access in `queueAccess.ts`, add Store Out in `scan.ts` createCollectScan, verify shift logic in `collectShift.ts`
- Frontend: Fix card CSS in `pages.css` for symmetric input/button, verify notification Bell in `Topbar.tsx`, verify queue display in `ProductionQueuePage.tsx`
- Tests: Add tests for Store Out, queue access, shift boundaries, notifications

**Tech Stack:** TypeScript, React, Express, Prisma, PostgreSQL, Vite

**Spec:** This plan implements the requirements from the user's detailed specification.

## Global Constraints

- No push to GitHub; new local commit only after all checks pass
- Do not amend/overwrite commit `d10e4c5`
- Do not change `DATABASE_URL`; use production DB `postgresql://postgres:123456@localhost:5432/wpc?schema=public`
- No trial DB, no reset/truncate/delete operational data
- No `wpc_audit` tables, no broad redesign
- Backend: `http://127.0.0.1:4000/api`, Frontend: `http://127.0.0.1:5173/`
- Shift windows: Shift 1 07:30–20:30, Shift 2 20:30–07:30 next day (Asia/Jakarta)
- Source of truth: `KanbanScanEvent.createdAt` in Asia/Jakarta
- Quantity resolver: KanbanPartConfig.quantity → ProductionPart.packaging → StockItem.packaging → default 1
- Location resolver: KanbanPartConfig.storeLocation → StockItem.location
- Stock types: 'Store In', 'Store Out' (existing), 'Collect Pickup' (available in type)
- Idempotency: retry/replay/concurrent must not double stock movement

## Review Focus

1. **Insufficient Store Assy stock on collect scan** → Must reject scan, no QueueItem, no Store Out, clear error message
2. **Concurrent collect scans for same PN** → Must not oversell stock (atomic conditional update)
3. **Operator Assy not seeing other operators' Assy scans** → Must see all Assy queue items regardless of area assignment
4. **Print button/input height mismatch on cards** → Must be symmetric, same height, aligned baseline
5. **Scan notification Bell not showing for Admin/Leader** → Must show red dot, persist until read, no auto-toast

---

### Task 1: Fix Card UI - Symmetric Input/Button Height

**Files:**
- Modify: `frontend/src/styles/pages.css` (production-queue-card__quantity, production-queue-card__actions, production-queue-card__actions .btn)
- Test: Visual verification on desktop

**Interfaces:**
- Consumes: Existing card structure in `ProductionQueuePage.tsx`
- Produces: CSS fix for symmetric controls

- [ ] **Step 1: Analyze current CSS for input and button heights**

Current: `.production-queue-card__quantity` uses `display: grid; gap: 4px; width: min(100%, 120px)` with label + input. Button has `min-width: 100px` but no explicit height.

- [ ] **Step 2: Implement symmetric height fix**

Set explicit `height: 36px` (or matching design system control height) for both input and button. Ensure `box-sizing: border-box`, same `border-radius`, vertical alignment via `align-items: center` on flex container.

```css
.production-queue-card__quantity {
  display: flex;
  align-items: center;
  gap: 6px;
  width: min(100%, 140px);
}
.production-queue-card__quantity input {
  height: 36px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 13px;
}
.production-queue-card__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: auto;
  padding-top: 4px;
}
.production-queue-card__actions .btn {
  height: 36px;
  min-width: 100px;
  padding: 0 14px;
}
```

- [ ] **Step 3: Verify responsive behavior at container query breakpoints**

Check `@container production-queue-card (max-width: 360px)` maintains symmetry.

- [ ] **Step 4: Manual visual verification**

Open `http://127.0.0.1:5173/production/queue` (or Assy queue) and verify:
- 1, 2, 3, many cards: all same height
- Input and button same height, baseline aligned
- Long Part Number doesn't push button out
- Orange WPC theme preserved

- [ ] **Step 5: Commit**

```bash
git add frontend/src/styles/pages.css
git commit -m "fix: symmetric input/button height on queue cards"
```

---

### Task 2: Fix Queue Access - Operator Assy Sees All Assy Items

**Files:**
- Modify: `backend/src/lib/queueAccess.ts` (visibleQueueItems function)
- Test: `backend/tests/queueAccess.test.ts`

**Interfaces:**
- Consumes: `visibleQueueItems(role, items, areas)` called from `/production/queue` route
- Produces: Modified filtering for Operator Assy/Sub Assy

- [ ] **Step 1: Write failing test for Operator Assy seeing all Assy**

```typescript
test('operator_assy sees all Assy items regardless of area assignment', () => {
  const assyItem1 = { line: 'Robot G', type: 'Assy', partNumber: 'PN-1' }
  const assyItem2 = { line: 'Robot H', type: 'Assy', partNumber: 'PN-2' }
  const areas = [{ line: 'Robot G', type: 'Assy', partNumbers: ['PN-1'] }] // Only assigned to Robot G
  const visible = visibleQueueItems('operator_assy', [assyItem1, assyItem2], areas)
  assert.equal(visible.length, 2) // Should see both
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npm test -- tests/queueAccess.test.ts`
Expected: FAIL - operator_assy only sees Robot G items

- [ ] **Step 3: Modify visibleQueueItems to allow Operator Assy all Assy**

In `queueAccess.ts`, change the operator filter logic:
- For `operator_assy`: return all items where `item.type === 'Assy'`
- For `operator_sub_assy`: return all items where `item.type === 'Sub_Assy'`
- For `operator_both`: return all items where type is Assy or Sub_Assy
- Keep area filtering only for other operator types (if any)

```typescript
export function visibleQueueItems<T extends QueueAccessItem>(
  role: string,
  items: T[],
  areas: AreaKey[],
): T[] {
  if (role === 'admin' || role === 'leader' || role === 'management') return items
  if (role === 'operator_assy') return items.filter(item => item.type === 'Assy')
  if (role === 'operator_sub_assy') return items.filter(item => item.type === 'Sub_Assy')
  if (role === 'operator_both') return items.filter(item => item.type === 'Assy' || item.type === 'Sub_Assy')
  return []
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npm test -- tests/queueAccess.test.ts`
Expected: PASS

- [ ] **Step 5: Verify SSE access consistency**

Check `canReceiveQueueEvent` in `scanEvents.ts` - Management already returns true (line 127). Operator Assy should receive queue events for all Assy. Verify line 135-140 allows this.

- [ ] **Step 6: Run all backend tests**

Run: `cd backend && npm test`
Expected: All 279 tests pass

- [ ] **Step 7: Commit**

```bash
git add backend/src/lib/queueAccess.ts backend/tests/queueAccess.test.ts
git commit -m "fix: operator_assy sees all Assy queue items"
```

---

### Task 3: Add Store Out on Collect Scan

**Files:**
- Modify: `backend/src/lib/scan.ts` (createCollectScan function)
- Modify: `backend/src/lib/stock.ts` (ensure Collect Pickup type works)
- Test: `backend/tests/scanCollect.test.ts` (new or existing)

**Interfaces:**
- Consumes: `createCollectScan` called from scan routes
- Produces: Store Out stock movement with type 'Collect Pickup' or 'Store Out'

- [ ] **Step 1: Write failing test for Store Out on collect scan**

```typescript
test('collect scan does Store Out from Store Assy', async () => {
  // Setup: StockItem with 100 pcs at Store Assy location
  // Action: createCollectScan for PN with qtyPerKanban=10
  // Assert: Stock decremented by 10, ledgerEntry type='Store Out' (or 'Collect Pickup')
  // Assert: QueueItem created, kanbanScanEvent created
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npm test -- tests/scanCollect.test.ts`
Expected: FAIL - no Store Out happening

- [ ] **Step 3: Implement Store Out in createCollectScan**

In `createCollectScan` transaction (after plan check, before kanbanScanEvent create):
1. Resolve quantity per Kanban using existing `resolveQtyPerKanban` (already imported)
2. Resolve store location using `getStoreLocation` or KanbanPartConfig.storeLocation → StockItem.location
3. Validate stock availability at that location (conditional updateMany with `store: { gte: qty }`)
4. Apply Store Out via `applyStockMovement` with type 'Store Out' (or 'Collect Pickup')
5. If stock insufficient, throw error → scan rejected, no QueueItem created

Key changes in `createCollectScan`:
```typescript
// After plan check, before event creation
const qtyPerKanban = resolvedQty.value // from resolveQtyPerKanban
const storeLocation = config?.storeLocation ?? stock?.location
const location = await tx.inventoryLocation.findUnique({ where: { code: storeLocation } })
if (!location || location.status !== 'active') throw error

// Atomic stock decrement
const stockCheck = await tx.stockItem.updateMany({
  where: { partNumber, store: { gte: qtyPerKanban } },
  data: { store: { decrement: qtyPerKanban } }
})
if (stockCheck.count === 0) throw new Error('Stok Store Assy tidak mencukupi...')

// Record stock movement
await applyStockMovement(tx, {
  partNumber,
  delta: -qtyPerKanban,
  type: 'Store Out',
  location: storeLocation,
  reference: `SCAN:${kanbanId}`,
  user: actor.name
})
```

- [ ] **Step 4: Ensure idempotency - replay doesn't double decrement**

In `replay()` function: return existing result without re-executing stock movement. The existing replay already returns early if kanbanScanEvent exists with queueItemId. Verify this covers stock movement.

- [ ] **Step 5: Run test to verify it passes**

Run: `cd backend && npm test -- tests/scanCollect.test.ts`
Expected: PASS

- [ ] **Step 6: Run all backend tests**

Run: `cd backend && npm test`
Expected: All 279+ tests pass

- [ ] **Step 7: Commit**

```bash
git add backend/src/lib/scan.ts backend/tests/scanCollect.test.ts
git commit -m "feat: Store Out on collect scan from Store Assy"
```

---

### Task 4: Verify Shift Logic & Label Display

**Files:**
- Verify: `backend/src/lib/collectShift.ts` (already correct)
- Verify: `backend/src/routes/production.ts` buildQueueLabel uses sourceShift
- Verify: `frontend/src/pages/production/ProductionQueuePage.tsx` shows "Scan Shift X → Produksi Shift Y"
- Test: Existing shift tests in `backend/tests/collectShift.test.ts`

**Interfaces:**
- Consumes: shift config, scan timestamp
- Produces: sourceShift, targetShift, targetDate on scan event and QueueItem

- [ ] **Step 1: Verify collectShift.ts matches spec**

Fixed windows: Shift 1 07:30–20:30, Shift 2 20:30–07:30 next day
Mapping: sourceShift 1 → targetShift 2 (same date), sourceShift 2 → targetShift 1 (same date)
Target date = Jakarta calendar date of scan

- [ ] **Step 2: Verify buildQueueLabel uses sourceShift**

In `production.ts` line 418: `shift: item.sourceShift ?? undefined` ✓

- [ ] **Step 3: Verify queue card shows both shifts**

In `ProductionQueuePage.tsx` lines 414-418: Shows "Scan Shift X → Produksi Shift Y" ✓

- [ ] **Step 4: Run shift tests**

Run: `cd backend && npm test -- tests/collectShift.test.ts tests/shiftHandover.test.ts`
Expected: All pass (12 tests)

- [ ] **Step 5: Commit** (if any verification changes needed)

---

### Task 5: Verify Bell Notifications

**Files:**
- Verify: `frontend/src/components/layout/Topbar.tsx` (Bell with scan notifications)
- Verify: `frontend/src/lib/scanNotifications.ts` (dedupe, per-account, snapshot filter)
- Verify: `frontend/src/contexts/QueueContext.tsx` dispatches `wpc:scan-notification`
- Verify: `backend/src/routes/scan.ts` SSE filters by `canReceiveScanEvent` (admin/leader only)

**Interfaces:**
- Consumes: SSE scan events
- Produces: Bell red dot, dropdown with scan notifications

- [ ] **Step 1: Verify Topbar scan notification logic**

- Per-account localStorage: `wpc.scan-notifications.v1:${user.id}` ✓
- Per-account read state: `wpc.notifications.read.v2:${user.id}` ✓
- Snapshot filter: `detail.source === 'snapshot'` ignored ✓
- Dedupe by stable ID: `scanNotificationId` uses requestCode/queueItemId ✓
- Red dot: `unread` count includes scanAlerts ✓
- Mark All Read: merges scan + stock read IDs ✓
- Admin/Leader only: `canShowScanNotification` ✓

- [ ] **Step 2: Verify QueueContext dispatches scan events**

Line 183-184: dispatches `wpc:scan-notification` for admin/leader ✓

- [ ] **Step 3: Verify backend SSE filters scan events for admin/leader only**

Line 54 in `scan.ts`: `canReceiveScanEvent(user.role)` ✓

- [ ] **Step 4: Run notification tests**

Run: `cd backend && npx tsx --test ../frontend/tests/scanNotifications.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** (if any verification changes needed)

---

### Task 6: Add/Update Tests for Integrated Scenarios

**Files:**
- Create: `backend/tests/queueVisibilityShiftUi.test.ts` (frontend tests via tsx)
- Create: `backend/tests/storeOutCollectScan.test.ts` (new backend test)
- Update: existing tests as needed

**Interfaces:**
- Tests cover: queue access, shift boundaries, Store Out, notifications

- [ ] **Step 1: Write frontend test for queue visibility**

```typescript
// frontend/tests/queueVisibilityShiftUi.test.ts
test('operator_assy sees all Assy items from all operators', () => {
  // Check ProductionQueuePage.tsx doesn't filter by activeShift for operators
  // Check visibleQueueItems allows all Assy for operator_assy
})
test('queue card shows Scan Shift → Produksi Shift', () => {
  // Verify sourceShift and targetShift displayed
})
test('card input/button symmetric height', () => {
  // Verify CSS classes exist
})
```

- [ ] **Step 2: Write backend test for Store Out atomicity**

```typescript
// backend/tests/storeOutCollectScan.test.ts
test('concurrent collect scans do not oversell stock', async () => {
  // Setup stock = 10
  // Fire 2 concurrent createCollectScan for qty=10 each
  // Only 1 should succeed, other rejected with stock error
  // Final stock = 0
})
test('replay does not double decrement stock', async () => {
  // Scan once, then replay with same idempotencyKey
  // Stock decremented only once
})
test('insufficient stock rejects scan, no QueueItem created', async () => {
  // Setup stock = 5, qtyPerKanban = 10
  // Scan rejected, no QueueItem, no kanbanScanEvent
})
```

- [ ] **Step 3: Run all tests**

Run: `cd backend && npm test && npx tsx --test ../frontend/tests/*.test.ts`
Expected: All pass

- [ ] **Step 4: Commit**

```bash
git add backend/tests/storeOutCollectScan.test.ts frontend/tests/queueVisibilityShiftUi.test.ts
git commit -m "test: integrated queue visibility, shift, Store Out tests"
```

---

### Task 7: Final Verification & Handoff

**Files:**
- Verify: All checks pass
- Create: `docs/superpowers/handoffs/2026-12-04-integrated-queue-shift-notification-store-cycle-handoff.md`

**Steps:**

- [ ] **Step 1: Run all backend tests**

Run: `cd backend && npm test`
Expected: All pass

- [ ] **Step 2: Run all frontend tests**

Run: `cd backend && npx tsx --test ../frontend/tests/*.test.ts`
Expected: All pass

- [ ] **Step 3: Typecheck backend**

Run: `cd backend && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Typecheck frontend**

Run: `cd frontend && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Build frontend**

Run: `cd frontend && npm run build`
Expected: Success

- [ ] **Step 6: Prisma validate**

Run: `cd backend && npx prisma validate`
Expected: Valid

- [ ] **Step 7: Prisma migrate status**

Run: `cd backend && npx prisma migrate status`
Expected: Up to date (no DB changes needed for this plan)

- [ ] **Step 8: Git diff check**

Run: `git diff --check`
Expected: No whitespace errors

- [ ] **Step 9: Git status review**

Run: `git status && git diff HEAD~1 --stat`
Expected: Clean working tree, only intended changes

- [ ] **Step 10: Create handoff document**

Document all changes, test results, manual verification needed.

- [ ] **Step 11: Create final local commit**

```bash
git add -A
git commit -m "feat: integrated queue UI, access, shift, notifications, Store Assy cycle

- Fix card input/button symmetric height
- Operator Assy sees all Assy queue items (cross-operator visibility)
- Store Out on collect scan from Store Assy (atomic, idempotent)
- Shift source of truth: backend KanbanScanEvent.createdAt (Asia/Jakarta)
- Bell notifications for Admin/Leader scan events
- All tests pass, typecheck clean, build successful"
```

---

## Summary of Changes

| Area | Files Modified | Key Change |
|------|---------------|------------|
| Card UI | `pages.css` | Symmetric 36px height for input/button |
| Queue Access | `queueAccess.ts`, `queueAccess.test.ts` | Operator Assy sees all Assy items |
| Store Cycle | `scan.ts`, `scanCollect.test.ts` | Store Out on collect scan |
| Shift | `collectShift.ts` (verify), `production.ts` (verify) | Backend timestamp source of truth |
| Notifications | `Topbar.tsx`, `scanNotifications.ts`, `QueueContext.tsx`, `scan.ts` (verify) | Bell with per-account scan notifications |
| Tests | Multiple test files | Integrated coverage |