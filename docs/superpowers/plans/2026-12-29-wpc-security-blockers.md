# WPC Security Blockers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the critical and high-risk audit findings in scan, stock, printing, production entry, and auth/admin flows without breaking the current queue, weekly-plan, or print workflows.

**Architecture:** Fix trust boundaries at the source of each flow. Device scan auth gets a lease and restricted scope. Scan requests become actor-scoped and idempotent. Material state changes become one conditional transaction. Print recovery becomes row-locked and quantity-based. Queue printing sends only queue metadata; the server renders the label and enforces printer routing. Production entry and auth/admin actions get explicit authorization and token revocation.

**Tech Stack:** TypeScript, Express, Prisma/PostgreSQL, node:test, React/Vite, Windows PowerShell spooler.

**Spec:** Read-only audit findings dated 2026-12-29 (scan/stock, printing/queue, auth/admin). This plan covers blockers first. Medium/low items not listed in a task are in the Phase 2 Backlog at the end.

## Global Constraints

- Do not push or upload anything to GitHub. Local commits only; the user handles remote updates.
- Use the real workspace and `public` database for inspection only. Do not create trial schemas, worktrees, alternate ports, or duplicate probe scripts.
- Do not run DB tests against `DATABASE_URL=...schema=public`. Use the existing test harness/mocks; never set `DATABASE_URL` to `wpc_audit`.
- Preserve existing uncommitted working-tree changes. Do not revert unrelated files.
- Commit only files belonging to the current task. Do not bundle unrelated working-tree changes.
- Follow existing code patterns: Zod validation, Prisma transactions, conditional `updateMany`, existing test harness.
- All new authorization failures return 403; state conflicts return 409; invalid payloads return 400/422.
- Every task ends with the stated unit/type checks passing before commit.

## Review Focus

1. **Stale scanner after deploy:** a scanner with no heartbeat must be rejected, including the current HP Scanner row with `lastSeen=2026-12-11`.
2. **Existing printed labels:** changing production scan payload to signed JSON makes old plain/short payloads fail; plan must state the reprint path.
3. **Print recovery during an active spool:** stale admin requests must not touch a newer job.
4. **Partial print recovery:** confirming one uncertain job must credit only that job's `labelQuantity`, never jump to `item.taken`.
5. **DB test safety:** every DB test must use the existing test database helper; never point tests at `public`.

---

## Phase 1 — Security Blockers

### Task 1: Restrict device principal and pairing-code disclosure

**Files:**
- Modify: `backend/src/shared/scanPrincipal.ts`
- Modify: `backend/src/modules/users/users.ts:323-338`, `:460-467`
- Modify: `backend/tests/unit/scanPrincipal.test.ts`
- Modify: `backend/tests/db/deviceRegistration.test.ts`

**Interfaces:**
- Consumes: `ScanPrincipal`, `ScanPartType` from `backend/src/shared/scanPrincipal.ts`.
- Produces: `authorizeScanPrincipal(principal, partType)` permits `kind === 'device'` only for supplier part types (`Press_Part`, `Child_Part`, `Bolt`, `Nut`). Production `Assy`/`Sub_Assy` scans require `kind === 'user'`.
- Produces: `GET /api/users/devices` returns `pairingCode` only when `req.user.role === 'admin'`. `PATCH /api/users/devices/:id` rejects sensitive fields (`type`, `status`, `pairingCode`, `windowsPrinterName`, `isDefault`) for non-admin users.

- [ ] **Step 1: Write failing unit test for device principal scope**

Add to `backend/tests/unit/scanPrincipal.test.ts`:

```ts
test('device principal cannot scan production part types', () => {
  const result = authorizeScanPrincipal(devicePrincipal, 'Assy')
  assert.equal(result.ok, false)
  assert.equal(result.status, 403)
})

test('device principal can scan supplier part types', () => {
  assert.equal(authorizeScanPrincipal(devicePrincipal, 'Press_Part').ok, true)
})
```

- [ ] **Step 2: Run the unit test and confirm failure**

Run: `node --import=tsx --import=./tests/helpers/unitEnv.ts --test tests/unit/scanPrincipal.test.ts` from `backend`.
Expected: FAIL because `authorizeScanPrincipal` currently returns `{ ok: true }` for every device principal.

- [ ] **Step 3: Implement the device scope check**

In `backend/src/shared/scanPrincipal.ts`, define the supplier type set and return denied when `principal.kind === 'device'` and `partType` is `Assy` or `Sub_Assy` or null/unknown. Keep user role authorization unchanged.

- [ ] **Step 4: Write failing DB/API test for pairing-code disclosure**

Add to `backend/tests/db/deviceRegistration.test.ts`:

```ts
test('management and leader device list does not expose raw pairingCode', async () => {
  const response = await request(app)
    .get('/api/users/devices')
    .set('Authorization', `Bearer ${leaderToken}`)
  assert.equal(response.status, 200)
  assert.equal(response.body[0].pairingCode, undefined)
})

test('leader cannot patch pairingCode or device status', async () => {
  const response = await request(app)
    .patch(`/api/users/devices/${deviceId}`)
    .set('Authorization', `Bearer ${leaderToken}`)
    .send({ status: 'online', pairingCode: 'SCN-HACKED01' })
  assert.equal(response.status, 403)
})
```

- [ ] **Step 5: Implement the disclosure and sensitive-field guard**

In `backend/src/modules/users/users.ts`:
- Change `GET /devices` handler to receive `req: AuthenticatedRequest`; map devices to omit `pairingCode` unless `req.user?.role === 'admin'`.
- In `PATCH /devices/:id`, define `const sensitiveFields = ['type', 'status', 'pairingCode', 'windowsPrinterName', 'isDefault'] as const`; if any key is present in `req.body` and `req.user?.role !== 'admin'`, return 403.

- [ ] **Step 6: Run tests and typecheck**

Run: unit test above, `backend/tests/db/deviceRegistration.test.ts` via existing test harness, and `npm run typecheck` in `backend`.
Expected: all pass; no `pairingCode` leakage for non-admin.

- [ ] **Step 7: Commit only task files**

```bash
git add backend/src/shared/scanPrincipal.ts backend/src/modules/users/users.ts backend/tests/unit/scanPrincipal.test.ts backend/tests/db/deviceRegistration.test.ts
git commit -m "fix(scan): restrict device principal and hide pairing codes"
```

---

### Task 2: Add scanner heartbeat lease and stale-device rejection

**Files:**
- Modify: `backend/src/middleware/scanAuth.ts:55-172`
- Modify: `backend/src/modules/scan/scan.ts:36-48` (add heartbeat route)
- Modify: `backend/src/modules/scan/scanProcess.ts:133-136`
- Modify: `backend/tests/unit/scanAuth.test.ts`
- Modify: `backend/tests/db/scanRoute.test.ts`

**Interfaces:**
- Produces: `export const SCAN_DEVICE_LEASE_MS = 120_000`
- Produces: `POST /api/scan/devices/:id/heartbeat` accepts `{ pairingCode: string }`, verifies device `type='Scanner'`, `status='online'`, matching `pairingCode`, updates `lastSeen = new Date()`, returns `{ ok: true }`.
- `resolveOnlineDevice` rejects when `lastSeen` is null or older than `SCAN_DEVICE_LEASE_MS` with 403 `inactiveDeviceMessage`.

- [ ] **Step 1: Write failing unit tests for stale and fresh devices**

In `backend/tests/unit/scanAuth.test.ts` add cases:
- `lastSeen` 10 minutes old + `status='online'` -> 403.
- `lastSeen` 10 seconds old + `status='online'` -> next() called.
- body pairing code valid but `lastSeen=null` -> 403.

- [ ] **Step 2: Run tests and confirm failure**

Run: `node --import=tsx --import=./tests/helpers/unitEnv.ts --test tests/unit/scanAuth.test.ts` from `backend`.
Expected: stale-device test currently passes auth instead of rejecting.

- [ ] **Step 3: Implement lease check**

In `backend/src/middleware/scanAuth.ts`:
- Add `lastSeen?: Date | null` to `ScanDeviceLike`.
- Export `SCAN_DEVICE_LEASE_MS = 120_000`.
- In `resolveOnlineDevice`, after status check, compute `Date.now() - new Date(device.lastSeen).getTime()`; reject if missing/NaN or greater than lease.
- In `findDeviceByPairingCode`, select `lastSeen`.

- [ ] **Step 4: Add heartbeat route and DB test**

In `backend/src/modules/scan/scan.ts`, add before `POST /`:

```ts
const heartbeatSchema = z.object({ pairingCode: z.string().min(1) })
router.post('/devices/:id/heartbeat', scanLimiter, async (req, res, next) => { ... })
```

The handler finds `Device` by id, checks `type === 'Scanner'`, `status === 'online'`, normalized pairing code match, updates `lastSeen`, returns `{ ok: true }`.

Add DB test in `backend/tests/db/scanRoute.test.ts`: heartbeat updates `lastSeen`; stale `lastSeen` scan returns 403.

- [ ] **Step 5: Run tests and typecheck**

Run unit scan auth test, DB scan route test via existing harness, and `npm run typecheck` in `backend`.
Expected: pass.

- [ ] **Step 6: Commit only task files**

```bash
git add backend/src/middleware/scanAuth.ts backend/src/modules/scan/scan.ts backend/src/modules/scan/scanProcess.ts backend/tests/unit/scanAuth.test.ts backend/tests/db/scanRoute.test.ts
git commit -m "fix(scan): require scanner heartbeat lease"
```

---

### Task 3: Make production scans actor-scoped and require server-signed kanban payload

**Files:**
- Create: `backend/src/shared/kanbanSignature.ts`
- Modify: `backend/src/shared/scan.ts:29-43`, `:135-157`, `:240-319`, `:580-668`
- Modify: `backend/src/modules/scan/scan.ts:29-34`, `:112-139`
- Modify: `backend/src/config/env.ts`
- Modify: `backend/tests/unit/scanIdempotency.test.ts`
- Modify: `backend/tests/unit/scanCodeAccess.test.ts`
- Modify: `backend/tests/db/scanIdempotency.test.ts`

**Interfaces:**
- Produces: `signKanbanPayload(payload: Omit<KanbanBarcode, 'signature'>): string` and `verifyKanbanPayload(input: KanbanBarcode, secret: string): boolean` in `kanbanSignature.ts`, using HMAC-SHA256 over the canonical JSON fields excluding `signature`.
- `kanbanBarcodeSchema` adds `signature: z.string().min(16)`.
- `resolveKanbanScanCode` rejects unsigned or invalid-signature JSON with 422 `Kanban tidak valid atau belum ditandatangani. Cetak ulang kanban.`
- `POST /api/scan` requires `idempotencyKey` (min 8, max 128) for production scans; replay lookup compares stored `partNumber` and `line` before returning stored result.
- Production collect key uses `scopedIdempotencyKey(actor, code, key)` for advisory lock and `KanbanScanEvent.idempotencyKey`.

- [ ] **Step 1: Write failing tests for unsigned payload and cross-part replay**

In `backend/tests/unit/scanCodeAccess.test.ts`:
- JSON kanban without `signature` -> 422 and no transaction/stock movement.
- JSON with tampered `kanbanId` but old signature -> 422.

In `backend/tests/unit/scanIdempotency.test.ts`:
- Same `idempotencyKey` reused for different part -> `{ ok: false, status: 409, message: 'Idempotency key sudah dipakai untuk scan berbeda.' }`; no second stock movement.
- Missing `idempotencyKey` schema parse -> 422.

- [ ] **Step 2: Run tests and confirm failure**

Run both unit tests from `backend` with `node --import=tsx --import=./tests/helpers/unitEnv.ts --test ...`.
Expected: fail because unsigned payload currently accepted and key lookup is global.

- [ ] **Step 3: Implement signing and verification**

Create `backend/src/shared/kanbanSignature.ts` with stable field ordering from `canonicalKanbanPayload`. Add `KANBAN_SIGNING_SECRET` to `env.ts` (required in production; in development fallback to `JWT_SECRET` only if not production). Use `crypto.createHmac('sha256', secret)`. Update `resolveKanbanScanCode` to verify before master-data lookups.

- [ ] **Step 4: Scope production idempotency key**

In `backend/src/shared/scan.ts`, compute `const requestKey = scopedIdempotencyKey(actor, partNumber, input.idempotencyKey)` before `createCollectScan`. Use `requestKey` for replay lookup, advisory lock, and `KanbanScanEvent.create`. On replay, verify `existing.partNumber === partNumber`; otherwise return 409. Store the scoped key in the existing unique column. For legacy rows with raw keys, fall back to a second lookup by raw key and verify the same actor/code fingerprint; reject mismatch.

In `backend/src/modules/scan/scan.ts`, make `idempotencyKey` required in `scanSchema` and pass body/header key; update any frontend caller that does not send one.

- [ ] **Step 5: Update queue label payload**

In `backend/src/modules/production/production.ts:230-251`, change `buildQueueLabel` label payload from plain part number to signed JSON containing `version`, unique deterministic `kanbanId`, `partNumber`, `model`, `line`, `qty`, `partType`, `storeLocation`, `signature`. Derive `kanbanId = sha256(`${item.id}:${item.printedKanbans + 1}`).slice(0, 32)` so preview and final spool render the same identity for the active label. Keep `label.quantity` and display fields unchanged. Existing plain labels no longer work for production scan; document reprint requirement in the task commit message and UI copy.

- [ ] **Step 6: Run tests, typecheck, and scan suite**

Run unit tests above, `backend/tests/db/scanIdempotency.test.ts`, `backend/tests/db/scanCollect.test.ts`, and `npm run typecheck`.
Expected: pass; no unsigned JSON scan creates stock movement.

- [ ] **Step 7: Commit only task files**

```bash
git add backend/src/shared/kanbanSignature.ts backend/src/shared/scan.ts backend/src/modules/scan/scan.ts backend/src/modules/production/production.ts backend/src/config/env.ts backend/tests/unit/scanIdempotency.test.ts backend/tests/unit/scanCodeAccess.test.ts backend/tests/db/scanIdempotency.test.ts
git commit -m "fix(scan): require signed kanban payload and scoped idempotency"
```

---

### Task 4: Validate supplier scan input from master data

**Files:**
- Modify: `backend/src/shared/scan.ts:691-738`
- Modify: `backend/src/shared/materialScan.ts:1-4`
- Modify: `backend/tests/unit/materialScan.test.ts`
- Modify: `backend/tests/unit/scan.test.ts`

**Interfaces:**
- `createSupplierQueueRequest` ignores client-provided `qty` and `line`; quantity is `stock.packaging > 0 ? stock.packaging : 1`; line is `part?.line ?? null`.
- `resolveSupplierLine` remains exported but no longer prefers payload line.

- [ ] **Step 1: Write failing tests**

In `backend/tests/unit/scan.test.ts`: JSON payload `{ partNumber: '5220K816', qty: 999999, line: 'HACKED' }` creates material request with `pcsPerBox` from stock packaging and line from `ProductionPart`, not payload values.
In `backend/tests/unit/materialScan.test.ts`: `resolveSupplierLine('HACKED', 'Line A')` returns `'Line A'`.

- [ ] **Step 2: Run tests and confirm failure**

Run the two unit tests.
Expected: current code stores `999999` and `HACKED`.

- [ ] **Step 3: Implement master-data validation**

Remove `qty`/`payloadLine` extraction from `createSupplierQueueRequest`. Use `stock.packaging` and `part?.line`. Update `resolveSupplierLine` to accept only part line or fallback; keep function signature compatible for existing callers.

- [ ] **Step 4: Run tests and typecheck**

Run unit tests above and `npm run typecheck`.
Expected: pass.

- [ ] **Step 5: Commit only task files**

```bash
git add backend/src/shared/scan.ts backend/src/shared/materialScan.ts backend/tests/unit/materialScan.test.ts backend/tests/unit/scan.test.ts
git commit -m "fix(scan): ignore client supplier quantity and line"
```

---

### Task 5: Make material request status transition atomic

**Files:**
- Modify: `backend/src/modules/material/material.ts:98-163`
- Create: `backend/tests/db/materialRequestStatus.test.ts` (or add to existing material DB test if present)

**Interfaces:**
- `PATCH /api/material/requests/:id/status` reads request inside one Prisma transaction, computes movement inside the same transaction, and performs one conditional `updateMany` with `where: { id, status: request.status }`.
- If `updateMany.count === 0`, return 409 `Status permintaan berubah. Muat ulang data.`
- Closed statuses (`received`, `completed`) cannot transition to non-closed statuses.

- [ ] **Step 1: Write failing DB test for concurrent partial/received**

In new test file, create a waiting material request. Start two concurrent PATCH calls: one `partial`, one `received`. Assert final status is `received` or `partial` but never reopened; if `received`, exactly one stock movement ledger entry exists for that request reference.

- [ ] **Step 2: Run test and confirm failure**

Run the DB test through existing test harness (never against `public`).
Expected: race can overwrite closed status to `partial` or duplicate movement.

- [ ] **Step 3: Implement single-transaction transition**

Rewrite handler:

```ts
const updated = await prisma.$transaction(async (tx) => {
  const request = await tx.materialRequest.findUnique({ where: { id: String(req.params.id) } })
  if (!request) return { kind: 'notFound' as const }
  if (closedStatuses.has(request.status) && !closedStatuses.has(body.status)) {
    return { kind: 'invalid' as const }
  }
  const movement = stockMovementForRequest({ ... }, 'close', body.status)
  const claimed = await tx.materialRequest.updateMany({
    where: { id: request.id, status: request.status },
    data: { status: body.status, ...(body.note !== undefined ? { note: body.note } : {}) },
  })
  if (claimed.count === 0) return { kind: 'conflict' as const }
  if (movement) {
    await applyStockMovement(tx, {
      partNumber: request.partNumber,
      delta: movement.delta,
      type: movement.type,
      reference: request.code,
      user: req.user!.name,
    })
  }
  return { kind: 'ok' as const, request: await tx.materialRequest.findUniqueOrThrow({ where: { id: request.id } }) }
})
```

Map `notFound` -> 404, `invalid` -> 400, `conflict` -> 409, `ok` -> 200.

- [ ] **Step 4: Run tests and typecheck**

Run new DB test, existing material tests, and `npm run typecheck`.
Expected: pass; no double movement.

- [ ] **Step 5: Commit only task files**

```bash
git add backend/src/modules/material/material.ts backend/tests/db/materialRequestStatus.test.ts
git commit -m "fix(material): make status transition atomic"
```

---

### Task 6: Fix print recovery quantity, stale `sending`, and TOCTOU

**Files:**
- Modify: `backend/src/modules/printing/printRecovery.ts`
- Modify: `backend/src/modules/printing/printing.ts:280-316`
- Modify: `backend/tests/unit/printRecovery.test.ts`
- Modify: `backend/tests/db/printRecovery.test.ts`

**Interfaces:**
- `RecoverQueuePrintInput.jobs` becomes `Array<{ id: string; spoolStatus: string; labelQuantity: number; createdAt: Date }>`.
- `export const STALE_SPOOL_MS = 60_000`
- `printRecoveryBlockReason` blocks `sending` only when `Date.now() - createdAt.getTime() < STALE_SPOOL_MS`; stale `sending` is recoverable.
- `confirm-printed` computes `uncertainQty = sum(labelQuantity)` for jobs with `spoolStatus === 'unknown'` or stale `sending`; credits `min(item.taken - item.printedQty, uncertainQty)`, sets `printedQty` to new total, sets status `printed` only if new total >= `taken`, otherwise `pending`, increments `printedKanbans` by number of confirmed jobs, and updates only those job IDs.

- [ ] **Step 1: Write failing unit tests**

In `backend/tests/unit/printRecovery.test.ts`:
- `taken=25, printedQty=10, job labelQuantity=10 unknown` -> confirm credits 10, final `printedQty=20`, status `pending` (not `printed`).
- `taken=25, printedQty=10, job labelQuantity=15 unknown` -> confirm credits 15, final `printedQty=25`, status `printed`.
- Fresh `sending` blocked; `sending` older than 60s allowed.
- `confirm-printed` updates only uncertain job IDs, not a newer `sending` job.

- [ ] **Step 2: Run tests and confirm failure**

Run: `node --import=tsx --import=./tests/helpers/unitEnv.ts --test tests/unit/printRecovery.test.ts` from `backend`.
Expected: current code credits full `taken - printedQty` and blocks every `sending`.

- [ ] **Step 3: Implement recovery math**

Update `printRecovery.ts` interfaces and logic as above. Use `tx.queuePrintJob.updateMany({ where: { id: { in: confirmedJobIds } } })`; never update by `queueItemId` alone.

- [ ] **Step 4: Serialize recovery transaction**

In `backend/src/modules/printing/printing.ts`, move item/job reads inside `prisma.$transaction(async (tx) => { await tx.$queryRaw...FOR UPDATE; const item = ...; const jobs = ...; return recoverQueuePrint(tx, ...) })`. Pass `labelQuantity` and `createdAt` from `queuePrintJob`. Do not read outside the transaction.

Add DB test: start recovery with stale data, create a new spool job between read and recovery (or simulate via helper), assert new job is not changed by old recovery request.

- [ ] **Step 5: Run tests and typecheck**

Run unit and DB printRecovery tests, `printAccess.test.ts`, and `npm run typecheck`.
Expected: pass.

- [ ] **Step 6: Commit only task files**

```bash
git add backend/src/modules/printing/printRecovery.ts backend/src/modules/printing/printing.ts backend/tests/unit/printRecovery.test.ts backend/tests/db/printRecovery.test.ts
git commit -m "fix(printing): correct recovery quantity and serialize jobs"
```

---

### Task 7: Server-render queue labels and enforce printer routing/readiness

**Files:**
- Create: `backend/src/modules/printing/labelImage.ts`
- Modify: `backend/src/modules/printing/printing.ts:17-177`, `:320-326`
- Modify: `backend/src/modules/printing/printSpool.ts:48-54`, `:65-74`
- Modify: `backend/src/modules/production/production.ts:198-281` (export/share label builder)
- Modify: `frontend/src/lib/printingApi.ts:9-21`, `frontend/src/pages/production/ProductionQueuePage.tsx:300-315`, `frontend/src/pages/settings/PrintingPage.tsx:257-276`
- Modify: `backend/tests/unit/printSpool.test.ts`
- Create: `backend/tests/db/queueSpoolValidation.test.ts`

**Interfaces:**
- `spoolSchema` requires `queueItemId`, `requestId`, `queueItemQuantity`; removes `pngBase64`.
- `POST /api/printing/spool` loads queue item, runs `authorizePrint`, computes `labelQuantity`, validates `printerId` matches `KanbanPartConfig.printerId` when configured, then calls `renderQueueLabelPng(label)` server-side and `spoolPngToPrinter` with that PNG.
- `renderQueueLabelPng(input: QueueLabelInput, options: { labelSize: LabelSize; layout: LabelLayout }): Promise<string>`
- Non-queue spool path is removed; `/test-print` remains admin/leader only.

- [ ] **Step 1: Write failing tests**

In `backend/tests/unit/printSpool.test.ts`:
- `spoolSchema.parse({ printerId, pngBase64: 'x'.repeat(200) })` fails because queue fields are required.
- Printer readiness script includes rejection for `PrinterStatus` 6/7/8/9/11/16 and `ExtendedPrinterStatus` 6/7/8/9/11/16/19/20/21/22/23.

In `backend/tests/db/queueSpoolValidation.test.ts`:
- `/api/printing/spool` with queue fields but arbitrary PNG/without PNG succeeds only through server-rendered label; wrong `printerId` for part config returns 400.
- Operator cannot print queue item outside area/shift; existing `authorizePrint` behavior preserved.
- `/api/printing/spool` without queue fields returns 422.

- [ ] **Step 2: Run tests and confirm failure**

Run unit `printSpool.test.ts`; current schema accepts non-queue PNG and readiness script misses statuses.

- [ ] **Step 3: Add server-side renderer**

Add `backend/src/modules/printing/labelImage.ts` using `@napi-rs/canvas` and `qrcode` (add to `backend/package.json` dependencies). Copy `frontend/src/assets/aska_icon.png` to `backend/assets/aska_icon.png` for the renderer; keep label layout constants aligned with frontend `kanbanLabelImage.ts`. Extract `buildQueueLabel` to a shared backend function or export it from `production.ts` for `printing.ts` use.

- [ ] **Step 4: Enforce queue-only spool and printer config**

In `printing.ts`:
- Make queue fields required in `spoolSchema`.
- Remove `if (body.queueItemId ...)` optional branch; always validate queue item and `authorizePrint`.
- After loading item/config, compare `printer.id` with `kanbanConfig.printerId` when non-null; mismatch 400 `Printer tidak sesuai konfigurasi Kanban part ini.`
- Run `renderQueueLabelPng` before `spoolPngToPrinter`; do not accept client PNG.
- Keep reservation before spool; if renderer throws before spool, call `failQueuePrintBeforeSpool` (not `unknown`).

In `printSpool.ts`, extend `printerReadyCheckLines` non-ready status sets. Map `PrinterSettings.IsValid` / image load errors to `PrinterNotReadyError` with `WPC_PRINTER_INVALID`.

- [ ] **Step 5: Update frontend API and pages**

In `frontend/src/lib/printingApi.ts`, change `spoolKanbanLabel` to accept `{ printerId, queueItemId, requestId, quantity }` and post no `pngBase64`. Update `ProductionQueuePage.tsx` not to render PNG for spool; keep preview if needed. In `PrintingPage.tsx`, replace preview `/spool` call with `testPrintDevice(printer.id)`.

- [ ] **Step 6: Run tests, frontend build, backend typecheck**

Run backend unit tests, DB spool validation test, backend `npm run typecheck`, frontend `npm run typecheck` and `npm run build`.
Expected: pass; no client PNG accepted by spool endpoint.

- [ ] **Step 7: Commit only task files**

```bash
git add backend/package.json backend/package-lock.json backend/assets/aska_icon.png backend/src/modules/printing/labelImage.ts backend/src/modules/printing/printing.ts backend/src/modules/printing/printSpool.ts backend/src/modules/production/production.ts frontend/src/lib/printingApi.ts frontend/src/pages/production/ProductionQueuePage.tsx frontend/src/pages/settings/PrintingPage.tsx backend/tests/unit/printSpool.test.ts backend/tests/db/queueSpoolValidation.test.ts
git commit -m "fix(printing): server-render queue labels and enforce printer"
```

---

### Task 8: Authorize production result and NG writes by area and shift

**Files:**
- Create: `backend/src/shared/productionAccess.ts`
- Modify: `backend/src/modules/production/production.ts:544-670`
- Create: `backend/tests/unit/productionAccess.test.ts`
- Create: `backend/tests/db/productionResultAuthorization.test.ts`

**Interfaces:**
- `authorizeProductionEntry(user: AuthenticatedRequest['user'], input: { partNumber: string; type: 'Assy' | 'Sub_Assy'; line: string; shift: 1 | 2 }): AuthorizationResult`
- Admin/leader allowed. Operator must have matching part type in role, `line`/`type`/`partNumber` in `partSkills` or `areas`, and `shift === user.effectiveShift`.
- Both `/results` and `/ng` call this helper after loading `part`; also validate `part.line === body.line` and `part.type === body.type`.

- [ ] **Step 1: Write failing unit tests**

In `productionAccess.test.ts`:
- `operator_assy` with `Assy` skill for Line A cannot submit `Sub_Assy` or Line B or shift 2.
- `operator_sub_assy` cannot submit `Assy`.
- `operator_both` with matching skill and current shift passes.
- `admin`/`leader` pass.

- [ ] **Step 2: Run tests and confirm failure**

Run unit test. Expected: helper missing/current route accepts cross-area.

- [ ] **Step 3: Implement helper and route checks**

Add `productionAccess.ts` using existing `AreaKey`/`PartSkillKey`/`WorkAreaKey` patterns. In `production.ts` after `part` lookup, assert `part.line === body.line && part.type === body.type` or return 400; call `authorizeProductionEntry` and return 403 on failure. Apply to both `/results` and `/ng`.

- [ ] **Step 4: Add DB tests**

In `productionResultAuthorization.test.ts`: operator cannot post results/NG for other area/shift; own area/current shift succeeds; admin/leader succeed.

- [ ] **Step 5: Run tests and typecheck**

Run unit and DB tests, `npm run typecheck`.
Expected: pass.

- [ ] **Step 6: Commit only task files**

```bash
git add backend/src/shared/productionAccess.ts backend/src/modules/production/production.ts backend/tests/unit/productionAccess.test.ts backend/tests/db/productionResultAuthorization.test.ts
git commit -m "fix(production): scope result and NG writes to operator area"
```

---

### Task 9: Harden auth defaults, JWT, profile, and last-admin protection

**Files:**
- Modify: `backend/src/config/env.ts`
- Modify: `backend/src/modules/auth/auth.ts:116-118`, `:149`, `:229-252`
- Modify: `backend/src/middleware/auth.ts:66`
- Modify: `backend/src/modules/users/users.ts:507-599`
- Modify: `backend/prisma/seed.ts:325`, `:651`
- Modify: `backend/scripts/fix-data/seed_users.ts`
- Create: `backend/prisma/migrations/20261229140000_add_user_token_version/migration.sql`
- Modify: `backend/prisma/schema.prisma` (`User.tokenVersion Int @default(0)`)
- Modify: `backend/tests/unit/...` (new `authHardening.test.ts` or existing auth tests)
- Modify: `backend/tests/db/authRevocation.test.ts` (new or existing)

**Interfaces:**
- `env.ts` throws on startup when `NODE_ENV === 'production'` and `JWT_SECRET === 'change-me-in-production'` or length < 32.
- JWT payload includes `tv: user.tokenVersion`; `authenticate` verifies `algorithms: ['HS256']` and `payload.tv === user.tokenVersion`.
- Password change and admin password reset increment `tokenVersion`.
- `PATCH /auth/profile` uses `authenticate` only (no admin role guard).
- Seed users require `SEED_ADMIN_PASSWORD` env in non-test; seeding scanner uses random `SCN-XXXXXXXX`, never fixed `SCN-DEMO001`.
- `PATCH /users/:id` rejects demoting the last active admin.

- [ ] **Step 1: Write failing auth unit/DB tests**

Tests:
- Production env with default secret throws.
- Old JWT fails after password change (401).
- `/auth/profile` accepts operator token.
- Last admin role change returns 409.
- Seed helper does not return fixed pairing code `SCN-DEMO001`.

- [ ] **Step 2: Run tests and confirm failure**

Expected: current code accepts default secret, old token still works, profile returns 403 for operator, demote succeeds.

- [ ] **Step 3: Implement tokenVersion and JWT hardening**

Add migration and schema field. Update login sign payload and `authenticate` verify. Update password change and user admin update when password present to increment `tokenVersion`. Update `jwt.verify` algorithms list. Update `env.ts` production guard.

- [ ] **Step 4: Implement profile and admin guard and seed fixes**

Remove `requireRole('admin')` from `/auth/profile` (keep `authenticate`). In `users.ts` before updating role, if `existing.role === 'admin' && body.role && body.role !== 'admin'` count active admins and reject if <=1. In seed scripts, require env password for production/non-test; generate scanner pairing code with `SCN-${randomUUID().slice(0,8).toUpperCase()}`. Update README demo-account note if seed behavior changes.

- [ ] **Step 5: Add rate limit to change-password**

Add `passwordLimiter` in `backend/src/middleware/rateLimit.ts` keyed by `req.ip + req.user?.id`; apply to `POST /auth/change-password` with max 5 per 15m. Test 429 after five wrong current-password attempts.

- [ ] **Step 6: Run tests, prisma generate/typecheck**

Run auth tests, users tests, `npx prisma generate`, `npm run typecheck`. Do not run migration against `public`; create migration only and apply via normal deployment workflow later.
Expected: pass.

- [ ] **Step 7: Commit only task files**

```bash
git add backend/src/config/env.ts backend/src/modules/auth/auth.ts backend/src/middleware/auth.ts backend/src/modules/users/users.ts backend/prisma/seed.ts backend/scripts/fix-data/seed_users.ts backend/prisma/schema.prisma backend/prisma/migrations/20261229140000_add_user_token_version/migration.sql backend/src/middleware/rateLimit.ts README.md backend/tests/unit/... backend/tests/db/authRevocation.test.ts
git commit -m "fix(auth): harden JWT, revocation, profile, and admin guards"
```

---

## Phase 2 — Follow-up Backlog (medium/low, after blockers)

- **Task 10: Settings/settings allowlist & read scoping.** Restrict `PUT /settings/:key` to known keys; scope operator reads in `report.ts`, `inventory.ts`, `production.ts` reads, `dashboard.ts` by area. Files: `backend/src/modules/settings/settings.ts:362-375`, `backend/src/modules/report/report.ts`, `backend/src/modules/inventory/inventory.ts`, `backend/src/modules/dashboard/dashboard.ts`, `backend/src/modules/production/production.ts`.
- **Task 11: Global idempotency and collect-plan validation.** Move stock adjustment idempotency to unique table key; validate collect plan `line` against master part line. Files: `backend/src/modules/inventory/inventory.ts:142-160`, `backend/src/modules/production/collectPlan.ts:90-105`, `:119`.
- **Task 12: Ledger reconciliation.** Backfill/record `Opening` balances so `StockItem.store` matches `LedgerEntry` sum for all 31 parts. Read-only audit found 31/31 mismatches; do this as a controlled migration with admin reconciliation report.
- **Task 13: Printer/device admin validation.** Validate `windowsPrinterName` against Windows printer list, disallow duplicate active names, and restrict device status changes. Files: `backend/src/modules/users/users.ts:349-467`, `frontend/src/pages/users/DevicesPage.tsx`.

## Self-Review Notes

- Spec coverage: all high findings from scan/stock, printing/queue, and auth/admin audits map to tasks 1–9. Medium/low items are explicitly in Phase 2.
- Type consistency: task signatures use existing `ScanPrincipal`, `AuthenticatedRequest`, `AreaKey`, `LabelSize`, and `QueueItem` fields.
- Test safety: DB tests must use existing harness; no test targets `public`.
- Open operational requirement: Task 3 invalidates old unsigned JSON production labels. Print/reprint rollout must be communicated before deployment.
