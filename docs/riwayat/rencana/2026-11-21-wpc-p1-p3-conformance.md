# WPC P1-P3 Conformance Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the P1-P3 findings from the workflow conformance audit.

**Architecture:** Backend gains explicit scan authorization, stable kanban identity, server-side queue access, DB-backed shift config, and allocation fairness. Frontend consumes those backend decisions instead of localStorage-derived rules.

**Tech Stack:** TypeScript, Express, Prisma/PostgreSQL, React, Vite, Node built-in test runner.

**Spec:** `docs/superpowers/specs/2026-11-21-wpc-p1-p3-conformance.md`

## Global Constraints

- No new runtime dependency.
- No refactor outside files named in a task.
- Every schema change gets a committed Prisma migration under `backend/prisma/migrations/`.
- Backend tests run with `npm test` in `backend/`.
- Frontend verification runs `npm run typecheck` and `npm run build` in `frontend/`.
- No database, runtime, or end-to-end verification is claimed. Tests are pure unit tests plus static checks.
- Legal role strings are exactly `operator_assy`, `operator_sub_assy`, `operator_both`, `leader`, `admin`, `management`.

## Review Focus

- Expired or wrong-role scan credentials must not create requests — Task 1 test `authorizeScanRole` denies `management` and wrong operator type.
- A completed kanban must not be scanned into new work — Task 2 test rejects a completed source key.
- An operator from another line or type must not print — Task 3 test denies mismatched print access.
- Shift times must come from PostgreSQL, not browser storage — Task 4 test checks API-backed shift mapping and overnight rollover.
- Supplier scan without a line must still be accepted with `line = null`, and insufficient stock must fail atomically — Task 5 tests line resolution and stock failure.

---

### Task 1: Scan authentication and role authorization

**Files:**
- Modify: `backend/src/routes/scan.ts:14-91`
- Create: `backend/src/lib/scanAccess.ts`
- Test: `backend/tests/scanAccess.test.ts`

**Interfaces:**
- Consumes: `getKanbanPartType` from `backend/src/lib/scan.ts`.
- Produces: `authorizeScanRole(role: string, partType: 'Assy' | 'Sub_Assy' | null): { ok: true } | { ok: false; status: number; message: string }`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/scanAccess.test.ts` with these assertions:
- `authorizeScanRole('management', null).ok === false`.
- `authorizeScanRole('operator_assy', 'Sub_Assy').ok === false`.
- `authorizeScanRole('operator_sub_assy', 'Assy').ok === false`.
- `authorizeScanRole('operator_assy', 'Assy').ok === true`.
- `authorizeScanRole('operator_both', 'Sub_Assy').ok === true`.
- `authorizeScanRole('leader', null).ok === true`.
- `authorizeScanRole('admin', null).ok === true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/scanAccess.test.ts`
Expected: FAIL because `scanAccess.js` does not exist.

- [ ] **Step 3: Implement `authorizeScanRole` in `backend/src/lib/scanAccess.ts`**

Use the exact role set from Global Constraints. `null` partType is a supplier scan. Operators are type-restricted; `operator_both`, `leader`, and `admin` may scan both production types and supplier scans.

- [ ] **Step 4: Wire scan route**

In `backend/src/routes/scan.ts`:
- Add `authenticate` and `requireRole(...operationalRoles)` to `router.post('/')`.
- Keep pairing-code validation unchanged.
- Set `actor = { name: req.user!.name }`.
- Call `authorizeScanRole(req.user!.role, partType)` before production dispatch and with `null` before supplier dispatch.

- [ ] **Step 5: Verify**

Run: `npm test`
Expected: all tests pass, including the 7 new assertions.

- [ ] **Step 6: Commit**

Commit only the three files with message `fix(scan): require authenticated operational scan role`.

### Task 2: Stable kanban identity and completed-box duplicate block

**Files:**
- Modify: `backend/prisma/schema.prisma:204-249`
- Create migration: `backend/prisma/migrations/20261121121000_kanban_source_key/migration.sql`
- Create: `backend/src/lib/queue.ts`, `backend/tests/kanbanDedup.test.ts`
- Modify: `backend/src/lib/scan.ts:112-151`, `backend/src/routes/production.ts:107-152,393-439`

**Interfaces:**
- Consumes: `ProductionRequest`, `QueueItem`, `CompletedBox` Prisma types.
- Produces:
  - `hasCompletedSource(rows: Array<{ sourceBarcodePayload: string | null }>): boolean`.
  - `createQueueItemsForRequest(tx: Prisma.TransactionClient, input: CreateQueueItemsInput): Promise<QueueItem>`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/kanbanDedup.test.ts`:
- `hasCompletedSource([]) === false`.
- `hasCompletedSource([{ sourceBarcodePayload: null }]) === false`.
- `hasCompletedSource([{ sourceBarcodePayload: 'KAN-1' }]) === true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/kanbanDedup.test.ts`
Expected: FAIL because `queue.js` does not exist.

- [ ] **Step 3: Add schema fields and migration**

In `schema.prisma` add:
- `QueueItem.sourceBarcodePayload String?`
- `CompletedBox.sourceBarcodePayload String?`

Migration adds both nullable columns:
- `ALTER TABLE "QueueItem" ADD COLUMN "sourceBarcodePayload" TEXT;`
- `ALTER TABLE "CompletedBox" ADD COLUMN "sourceBarcodePayload" TEXT;`

- [ ] **Step 4: Implement helper files**

Create `backend/src/lib/queue.ts` with `hasCompletedSource` and `createQueueItemsForRequest`. The latter moves the current main-item and BOM sub-assy creation from `production.ts:107-152` into one reusable function. It sets `sourceBarcodePayload` from input on the main item only.

- [ ] **Step 5: Wire duplicate check and propagation**

- In `lib/scan.ts`, include `prisma.completedBox.findMany({ where: { sourceBarcodePayload: canonicalBarcode }, select: { sourceBarcodePayload: true } })` in the duplicate check.
- In `production.ts` allocation, replace inline queue creation with `createQueueItemsForRequest`.
- In `production.ts` print, write `sourceBarcodePayload: item.sourceBarcodePayload ?? item.barcodePayload` on `CompletedBox`.

- [ ] **Step 6: Verify**

Run: `npm run typecheck`
Expected: PASS.
Run: `npm test`
Expected: all tests pass.

- [ ] **Step 7: Commit**

Commit with message `fix(kanban): block rescan after completed box`.

### Task 3: Server-side print and queue access enforcement

**Files:**
- Create: `backend/src/lib/queueAccess.ts`, `backend/tests/queueAccess.test.ts`
- Modify: `backend/src/middleware/auth.ts:6-43`, `backend/src/routes/production.ts:200-261,267-288,315-325`

**Interfaces:**
- Consumes: `AuthenticatedRequest.user`.
- Produces:
  - `type AreaKey = { line: string; type: string; partNumbers: string[] }`.
  - `visibleQueueItems(role: string, items: QueueItem[], areas: AreaKey[]): QueueItem[]`.
  - `authorizePrint(role: string, item: QueueItem, areas: AreaKey[]): AuthorizationResult`.
  - `authorizeQueueMutation(role: string, item: QueueItem, areas: AreaKey[], fields: string[]): AuthorizationResult`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/queueAccess.test.ts` with these assertions:
- `visibleQueueItems('operator_assy', items, areas)` returns only matching line and type.
- `visibleQueueItems('admin', items, [])` returns all items.
- `authorizePrint('operator_sub_assy', assyItem, assyArea).ok === false`.
- `authorizePrint('admin', assyItem, []).ok === false`.
- `authorizePrint('leader', assyItem, []).ok === true`.
- `authorizePrint('operator_assy', otherLineAssyItem, assyArea).ok === false`.
- `authorizeQueueMutation('operator_assy', item, assyArea, ['status']).ok === false`.
- `authorizeQueueMutation('operator_assy', item, assyArea, ['priority']).ok === true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/queueAccess.test.ts`
Expected: FAIL because `queueAccess.js` does not exist.

- [ ] **Step 3: Implement pure helpers in `backend/src/lib/queueAccess.ts`**

Allowed print roles are exactly `operator_assy` and `leader`. Operators must match item line and type. Leader bypasses area restriction. Admin can read all but cannot print. `status` and `targetShift` changes require `admin` or `leader`; `priority` changes require a matching operator or leader.

- [ ] **Step 4: Expose user areas in auth middleware**

Extend `AuthenticatedRequest.user` with `areas: AreaKey[]`. In `authenticate`, query the user with `workAreas.workArea` and `partSkills.part`, then map to `AreaKey` using the same grouping logic as `backend/src/routes/auth.ts:41-64`.

- [ ] **Step 5: Wire production routes**

- `GET /queue`: after query, filter with `visibleQueueItems(req.user!.role, items, req.user!.areas)`.
- `PATCH /queue/:id`: load the item first, call `authorizeQueueMutation`, then update.
- `PUT /queue/order`: load all ids, deny when any item is outside `visibleQueueItems`.
- `POST /queue/:id/print`: call `authorizePrint` after item lookup; keep existing shift allocation check.

- [ ] **Step 6: Verify**

Run: `npm test`
Expected: all tests pass.
Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

Commit with message `fix(queue): enforce line and role access on server`.

### Task 4: Single DB source for shift configuration

**Files:**
- Modify: `backend/prisma/schema.prisma:396-408`
- Create migration: `backend/prisma/migrations/20261121121500_shift_operator_count/migration.sql`
- Modify: `backend/src/routes/master.ts:1241-1250`
- Modify: `frontend/src/types/index.ts:365-375`
- Modify: `frontend/src/lib/masterApi.ts`
- Create: `frontend/src/contexts/ShiftConfigContext.tsx`, `frontend/tests/shiftConfig.test.ts`
- Modify: `frontend/src/App.tsx`, `frontend/src/data/productionPlanning.ts`, `frontend/src/pages/master/ShiftsPage.tsx`, `frontend/src/pages/dashboard/DashboardPage.tsx`, `frontend/src/pages/production/AssyProductionPage.tsx`, `frontend/src/pages/production/SubAssyProductionPage.tsx`, `frontend/src/pages/production/ProductionQueuePage.tsx`, `frontend/src/pages/production/ProductionAllocationPage.tsx`, `frontend/src/contexts/QueueContext.tsx`

**Interfaces:**
- Consumes: `GET /master/shifts`, `POST /master/shifts`, `PATCH /master/shifts/:id`.
- Produces:
  - `ShiftConfigContextValue = { shifts: ShiftConfig[]; loading: boolean; error: string; reload(): Promise<void> }`.
  - `getShiftNumberAtFrom(shifts: ShiftConfig[], date?: Date): ShiftNumber | undefined`.
  - `shiftForNumberFrom(shifts: ShiftConfig[], shift: ShiftNumber): ShiftConfig | undefined`.
  - `getProductionDateForShiftFrom(shifts: ShiftConfig[], date?: Date): string`.
  - `getShiftProgressAtFrom(shifts: ShiftConfig[], date?: Date): number`.

- [ ] **Step 1: Write the failing test**

Create `frontend/tests/shiftConfig.test.ts` with these assertions:
- `getShiftNumberAtFrom(shifts, new Date('2026-11-21T08:00:00Z')) === 1` for Shift 1 `07:30-16:30` Asia/Jakarta.
- `getShiftNumberAtFrom(shifts, new Date('2026-11-21T14:00:00Z')) === 2` for Shift 2 `20:30-04:30` Asia/Jakarta.
- `getProductionDateForShiftFrom(shifts, new Date('2026-11-21T18:00:00Z'))` returns the next Jakarta date.
- `shiftWorkMinutes({ ...shift1, workHours: 7 })` uses `workHours` when positive.

Use `Asia/Jakarta` in the helper, matching backend `jakartaDateKey`.

- [ ] **Step 2: Run test to verify it fails**

Run: `../backend/node_modules/.bin/tsx --test tests/shiftConfig.test.ts` in `frontend/`.
Expected: FAIL because the helper module does not exist yet.

- [ ] **Step 3: Add backend fields**

- Add `ShiftConfig.operatorCount Int @default(0)` and migration `ALTER TABLE "ShiftConfig" ADD COLUMN "operatorCount" INTEGER NOT NULL DEFAULT 0;`.
- Add `operatorCount` to backend `shiftSchema`.

- [ ] **Step 4: Implement frontend API and context**

- Add `listShiftConfigs`, `upsertShiftConfig`, `patchShiftConfig` to `frontend/src/lib/masterApi.ts`.
- Add `workHours` and `operatorCount` to frontend `ShiftConfig` type.
- Create `ShiftConfigContext` loading from `GET /master/shifts` and exposing `reload`.
- Wrap the app in `ShiftConfigProvider` in `App.tsx`.

- [ ] **Step 5: Replace localStorage shift helpers**

In `productionPlanning.ts`, remove `SHIFT_CONFIG_KEY`, `readShiftConfigs`, and `saveShiftConfigs`. Keep workday and cycle-time storage. Change shift helpers to accept a `shifts` argument. Update all callers listed in Files to consume `useShiftConfig()` and pass `shifts`.

- [ ] **Step 6: Update ShiftsPage persistence**

`ShiftsPage` loads via context and saves through `upsertShiftConfig`/`patchShiftConfig`. It no longer calls `saveShiftConfigs`.

- [ ] **Step 7: Verify**

Run: `../backend/node_modules/.bin/tsx --test tests/shiftConfig.test.ts`
Expected: PASS.
Run: `npm run typecheck` and `npm run build`
Expected: PASS.
Run backend `npm test`
Expected: PASS.

- [ ] **Step 8: Commit**

Commit with message `fix(shifts): use database shift configuration`.

### Task 5: Material line routing and stock deduction

**Files:**
- Modify: `backend/prisma/schema.prisma:290-305`
- Create migration: `backend/prisma/migrations/20261121122000_material_line_stock_moved/migration.sql`
- Modify: `backend/src/lib/scan.ts:156-219`, `backend/src/routes/material.ts:130-163`
- Modify: `frontend/src/lib/inventoryApi.ts:118-122`, `frontend/src/pages/material/SupplierQueuePage.tsx:43-105,136-170`
- Create: `backend/tests/materialScan.test.ts`

**Interfaces:**
- Consumes: `StockItem`, `MaterialRequest`.
- Produces:
  - `resolveSupplierLine(payloadLine: unknown, partLine?: string | null): string | null`.
  - `scanResultQuantity(result: { request: { qty?: number; boxes?: number; pcsPerBox?: number } }): number`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/materialScan.test.ts`:
- `resolveSupplierLine('Line Assy', null) === 'Line Assy'`.
- `resolveSupplierLine(null, 'Robot G') === 'Robot G'`.
- `resolveSupplierLine(null, null) === null`.
- `resolveSupplierLine(123, null) === null`.
- `scanResultQuantity` returns `qty` for production result and `boxes * pcsPerBox` for supplier result.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/materialScan.test.ts`
Expected: FAIL because the new module does not exist.

- [ ] **Step 3: Add schema fields and migration**

`MaterialRequest.line String?`, `MaterialRequest.stockMovedAtScan Boolean @default(false)`. Migration adds nullable `line` and non-null boolean with default false.

- [ ] **Step 4: Implement scan deduction**

In `createSupplierQueueRequest`:
- Read optional `line` from JSON payload.
- Use `resolveSupplierLine`; look up linked `ProductionPart.line` as fallback.
- Inside the existing `$transaction`, call `applyStockMovement(tx, { partNumber, delta: -quantity, type: 'Supply Issue', reference: requestCode, user: actor.name })`.
- Write `line`, `stockMovedAtScan: true`, and `requester: actor.name`.
- If stock is insufficient, return status 409 with the existing stock helper error message.

- [ ] **Step 5: Prevent double deduction on close**

In `material.ts` status route, skip stock movement when `request.stockMovedAtScan` is true. Keep status change and audit unchanged.

- [ ] **Step 6: Update frontend**

- Extend `MaterialRequestRecord` with `line?: string | null`.
- Add a Line column to `SupplierQueuePage`.
- Use `scanResultQuantity` equivalent inline logic: `result.request.qty ?? result.request.boxes * result.request.pcsPerBox`.
- Include the line in the success notice when present.

- [ ] **Step 7: Verify**

Run: `npm test`
Expected: all tests pass.
Run frontend `npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

Commit with message `fix(material): route supplier kanban and deduct stock`.

### Task 6: Sub Assy direct queue on scan

**Files:**
- Modify: `backend/src/lib/scan.ts:128-151`
- Modify: `backend/src/lib/queue.ts`
- Modify: `backend/src/pages/production/ProductionQueuePage.tsx:443-452`
- Create: `backend/tests/queueRouting.test.ts`

**Interfaces:**
- Consumes: `createQueueItemsForRequest` from Task 2.
- Produces: `shouldQueueDirectly(partType: string): boolean`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/queueRouting.test.ts`:
- `shouldQueueDirectly('Sub_Assy') === true`.
- `shouldQueueDirectly('Assy') === false`.
- `shouldQueueDirectly('Sub Assy') === true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/queueRouting.test.ts`
Expected: FAIL because the helper does not exist.

- [ ] **Step 3: Implement and wire direct queue**

Add `shouldQueueDirectly` to `backend/src/lib/queue.ts`. In `createProductionScanRequest`, when it returns true:
- create `ProductionRequest` with `status: 'allocated'` and `targetShift: barcode.shift`;
- call `createQueueItemsForRequest` in the same transaction;
- audit text says the kanban entered the Sub Assy queue directly.

Assy scan keeps `status: 'pending'`.

- [ ] **Step 4: Update empty-state copy**

Change the empty-state text to: Sub Assy enters the queue on scan; Assy enters after admin allocation.

- [ ] **Step 5: Verify**

Run: `npm test`
Expected: all tests pass.
Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

Commit with message `fix(queue): create sub assy queue item on scan`.

### Task 7: Backend allocation capacity and shift fairness

**Files:**
- Create: `backend/src/lib/allocation.ts`, `backend/tests/allocation.test.ts`
- Modify: `backend/src/routes/production.ts:71-177`
- Modify: `frontend/src/contexts/QueueContext.tsx:177-199`, `frontend/src/pages/production/ProductionAllocationPage.tsx:523-539`

**Interfaces:**
- Produces:
  - `AllocationConflictError` with `suggestedShift: 1 | 2`.
  - `chooseAllocationShift(input: AllocationInput): AllocationDecision`.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/allocation.test.ts`:
- Given equal capacity and lower Shift 2 load, `chooseAllocationShift` returns `2` when no requested shift is supplied.
- Given requested Shift 1 over capacity and Shift 2 feasible, it throws `AllocationConflictError` with `suggestedShift === 2`.
- Given missing cycle time, it returns a warning containing `cycle time`.
- Given requested shift load within 15% of the alternative, it accepts the requested shift.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/allocation.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement pure allocation helper**

Use `workHours * 60` when positive; otherwise derive minutes from `start`, `end`, `breakStart`, and `breakEnd`. Load minutes are `remainingQty * cycleTime / 60`. Ignore missing cycle time in the sum but count it in the warning.

- [ ] **Step 4: Wire allocation endpoint**

- Make `targetShift` optional in `allocateSchema`; add optional `force` boolean only if needed to preserve manager override.
- Fetch active `ShiftConfig` rows named `Shift 1` and `Shift 2`.
- Fetch `cycleTime` for the request part and all queue items on the same line for both shifts.
- Call `chooseAllocationShift`. On `AllocationConflictError`, return 409 with `message` and `suggestedShift`.
- Use the helper result as `targetShift`. Include load details in the response and audit detail.

- [ ] **Step 5: Surface backend decision in frontend**

In `QueueContext.allocateRequest`, preserve the backend 409 `message` and `suggestedShift` in the returned error. In `ProductionAllocationPage`, show the backend message in the existing error callout. Do not compute the final shift client-side.

- [ ] **Step 6: Verify**

Run: `npm test`
Expected: all tests pass.
Run: frontend `npm run typecheck` and `npm run build`
Expected: PASS.

- [ ] **Step 7: Commit**

Commit with message `fix(allocation): enforce capacity and fair shift load`.

### Task 8: Final verification and whole-branch review

**Files:** No production code expected unless review findings require fixes.

- [ ] **Step 1: Run full verification**

Run backend: `npm test`, `npm run typecheck`, `npm run build`.
Run frontend: `../backend/node_modules/.bin/tsx --test tests/*.test.ts`, `npm run typecheck`, `npm run build`.
Expected: all commands exit 0.

- [ ] **Step 2: Dispatch whole-branch reviewer**

Use `requesting-code-review` with base `main` and current `HEAD`. Supply the spec path, this plan, and the Review Focus section verbatim.

- [ ] **Step 3: Fix Critical and Important findings only**

Each fix follows RED → GREEN and re-runs the full suite.

- [ ] **Step 4: Commit review fixes**

Commit with message `fix(review): address audit fix findings`.

- [ ] **Step 5: Finish branch**

Use `finishing-a-development-branch`. Do not merge or push without explicit user confirmation.
