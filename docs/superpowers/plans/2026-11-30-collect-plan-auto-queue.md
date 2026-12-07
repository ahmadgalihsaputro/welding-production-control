# Collect Plan + Auto Queue from Kanban Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make valid Assy kanban scans create production `QueueItem`s directly for the next shift, driven by `kanbanId` card identity and `CollectPlan` targets, with over-plan/unplanned exceptions instead of routine admin allocation.

**Architecture:** Extend kanban QR payload with required `kanbanId` and validate it at scan/print boundaries. Add `CollectPlan` and `KanbanScanEvent` models, a shift-target resolver based on active `ShiftConfig`, and an Assy collect processor that runs in one DB transaction: dedup by `kanbanId`, match/lock plan, update counters, create scan event and `QueueItem`, write audit, then publish SSE after commit. Keep Sub Assy BOM explosion and supplier/HID/manual scan flows intact.

**Tech Stack:** TypeScript, Express, Prisma/Postgres, Zod, React, Vite, Node test runner (`tsx --test`), existing WPC scan/SSE/printing modules.

**Spec:** `docs/superpowers/specs/2026-11-30-collect-plan-auto-queue-design.md`

## Global Constraints

- Work only in `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Use real DB `postgresql://postgres:123456@localhost:5432/wpc?schema=public` for backend tests/smoke. Do not use `wpc_audit`, trial worktrees/branches, or ports `4100/5123` as trial targets.
- Do not push/upload to GitHub. Local commits allowed only when user asks.
- TDD: failing test, red, minimal implementation, green, then commit.
- No physical scanner/camera claims.
- Keep BOM behavior: only `Sub_Assy` components explode into auto queue items; nut/bolt/press/child part do not become `QueueItem`.
- Preserve supplier scan, HID/manual scan, SSE dashboard, auth, rate limits, and idempotency protections.
- Master data single source: qty per kanban resolved through one resolver; do not add parallel free-form qty sources.

## Review Focus

1. **Old kanban rejected:** QR without `kanbanId` returns clear 4xx and creates nothing. Tests: Task 3 payload validation + Task 5 scan route/integration.
2. **Card identity dedup:** same `kanbanId` second scan returns 409 and does not create QueueItem/CollectPlan increments; different `kanbanId` same part creates separate QueueItem. Tests: Task 5.
3. **Shift mapping:** Shift 1 scan -> Shift 2 same day; Shift 2 scan -> Shift 1 next day; outside active shift window rejected. Tests: Task 4.
4. **Auto queue, no admin allocation:** valid Assy collect scan creates `QueueItem` directly with target shift/date/plan status; no pending `ProductionRequest` for this flow. Tests: Task 5/6.
5. **Over plan/unplanned:** scan above remaining plan or no plan still accepted, marked `over_plan`/`unplanned`, counters updated correctly. Tests: Task 5.
6. **Master qty single source:** plan calc, scan validation, print/preview read same resolver; mismatch reported/not silently duplicated. Tests: Task 2/7.
7. **SSE after commit:** scan events published only after DB commit; duplicate/replay emits nothing. Tests: Task 5.

## File Map

| File | Responsibility |
|---|---|
| `backend/prisma/schema.prisma` | Add `CollectPlan`, `KanbanScanEvent`, scan trace fields on `QueueItem`/`CompletedBox`/`ProductionRequest`. |
| `backend/prisma/migrations/*_collect_plan_auto_queue/migration.sql` | Tables, indexes, nullable trace columns, partial unique indexes for `kanbanId` where needed. |
| `backend/src/lib/kanbanMaster.ts` | New. Single-source qty-per-kanban resolver and mismatch report helpers. |
| `backend/src/lib/collectShift.ts` | New. Resolve source shift from scan time + `ShiftConfig`; compute target shift/date; reject outside window. |
| `backend/src/lib/collectPlan.ts` | New. CollectPlan CRUD helpers, qty calc, plan matching/increment, summary formatting. |
| `backend/src/lib/scan.ts` | Extend kanban payload schema with `kanbanId`; old card rejection; Assy collect path. |
| `backend/src/lib/scanProcess.ts` | Pass scan time/context; emit trace-aware events; keep supplier replay behavior. |
| `backend/src/lib/scanEvents.ts` | Extend event payload if needed (`planStatus`, `targetShift`, `collectDate`) without breaking existing consumers. |
| `backend/src/lib/scanPending.ts` | Include new Assy auto-queue counts if semantics change; keep authoritative pending counts. |
| `backend/src/routes/production.ts` | CollectPlan endpoints; adapt print route to include `kanbanId`; keep legacy request endpoints compatible. |
| `backend/src/routes/master.ts` | Use master qty resolver/sync rules where relevant. |
| `backend/src/lib/queue.ts` | Keep BOM explode unchanged; add any needed QueueItem input fields. |
| `frontend/src/lib/kanbanBarcode.ts` | Parse `kanbanId` in barcode payload type/guard. |
| `frontend/src/lib/kanbanLabelImage.ts` | QR value should encode full kanban payload for new cards, not part number only. |
| `frontend/src/components/ui/KanbanLabelPreview.tsx` | Pass payload containing `kanbanId`. |
| `frontend/src/pages/master/KanbanConfigPage.tsx` | Preview/generate payload with stable `kanbanId` per printed card action. |
| `frontend/src/pages/settings/PrintingPage.tsx` | Test print payload includes `kanbanId`. |
| `frontend/src/pages/production/ProductionQueuePage.tsx` | Print flow uses backend-generated payload containing `kanbanId`; no client-side fake payload missing identity. |
| `frontend/src/lib/productionApi.ts` | CollectPlan API types/functions; queue/request types for new fields. |
| `frontend/src/pages/production/CollectPlanPage.tsx` | New admin page for collect plan input and planned/scanned/remaining/over table. |
| `frontend/src/data/navigation.ts`, `frontend/src/App.tsx` | Add Collect Plan route/menu. |
| Backend tests | `collectShift.test.ts`, `collectPlan.test.ts`, `scanCollect.test.ts`, update scan/queue/route tests. |
| Frontend tests | update kanban label/preview/print tests; add collect plan page/navigation tests as needed. |

---

### Task 1: Schema and migration for collect plan + kanban identity

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/<timestamp>_collect_plan_auto_queue/migration.sql`
- Test: `backend/tests/schemaCollectPlan.test.ts` (lightweight schema/migration assertion) or migration smoke via Prisma commands

- [ ] **Step 1: Write failing schema tests**

Create `backend/tests/schemaCollectPlan.test.ts`:

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8')

test('schema defines CollectPlan and KanbanScanEvent', () => {
  assert.match(schema, /model CollectPlan \{/)
  assert.match(schema, /model KanbanScanEvent \{/)
  assert.match(schema, /collectDate\s+DateTime\s+@db\.Date/)
  assert.match(schema, /qtyPerKanbanAtPlan\s+Int/)
})

test('queue and completed box carry kanbanId trace fields', () => {
  assert.match(schema, /model QueueItem[\s\S]*kanbanId\s+String\?/)
  assert.match(schema, /model QueueItem[\s\S]*planStatus\s+String\?/)
  assert.match(schema, /model CompletedBox[\s\S]*kanbanId\s+String\?/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/schemaCollectPlan.test.ts`
Expected: FAIL because models/fields missing.

- [ ] **Step 3: Write minimal schema**

Add models:

```prisma
model CollectPlan {
  id                String   @id @default(cuid())
  collectDate       DateTime @db.Date
  deliveryDate      DateTime? @db.Date
  period            Int?
  collectShift      Int
  line              String
  partNumber        String
  model             String
  planPcs           Int
  planKanban        Int
  qtyPerKanbanAtPlan Int
  scannedPcs        Int      @default(0)
  scannedKanban     Int      @default(0)
  overPcs           Int      @default(0)
  overKanban        Int      @default(0)
  status            String   @default("active")
  note              String?
  createdBy         String?
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  part              ProductionPart @relation(fields: [partNumber], references: [partNumber], onDelete: Restrict)

  @@unique([collectDate, collectShift, line, partNumber])
  @@index([collectDate, collectShift, line])
}

model KanbanScanEvent {
  id              String   @id @default(cuid())
  kanbanId        String
  partNumber      String
  model           String
  line            String
  qtyPcs          Int
  scanAt          DateTime @default(now())
  sourceShift     Int
  targetShift     Int
  targetDate      DateTime @db.Date
  actorId         String?
  actorName       String
  actorKind       String
  scannerDeviceId String?
  source          String
  collectPlanId   String?
  queueItemId     String?
  outcome         String
  reason          String?
  createdAt       DateTime @default(now())

  @@index([kanbanId])
  @@index([scanAt])
  @@index([collectPlanId])
}
```

Extend `QueueItem` with nullable trace fields:

```prisma
  kanbanId            String?
  collectPlanId       String?
  collectDate         DateTime? @db.Date
  planStatus          String?
  scanEventId         String?
```

Extend `CompletedBox` and `ProductionRequest` with `kanbanId String?`.

- [ ] **Step 4: Add SQL migration for partial unique kanbanId**

Create migration SQL with raw indexes (Prisma cannot express partial unique cleanly):

```sql
-- partial unique: only new/known kanbanId values are unique
CREATE UNIQUE INDEX "QueueItem_kanbanId_key" ON "QueueItem"("kanbanId") WHERE "kanbanId" IS NOT NULL;
CREATE UNIQUE INDEX "CompletedBox_kanbanId_key" ON "CompletedBox"("kanbanId") WHERE "kanbanId" IS NOT NULL;
CREATE INDEX "KanbanScanEvent_outcome_kanbanId_idx" ON "KanbanScanEvent"("outcome", "kanbanId");
```

Do not make old rows invalid. Keep columns nullable.

- [ ] **Step 5: Run tests/migration checks**

Run:
- `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/schemaCollectPlan.test.ts`
- `cd backend; npx prisma validate`
- `cd backend; npx prisma migrate dev --name collect_plan_auto_queue` (only in real dev flow when approved; if migration already created manually, use `prisma migrate deploy/status` appropriately)

Expected: schema test PASS; Prisma schema valid.

- [ ] **Step 6: Commit**

```bash
git add backend/prisma/schema.prisma backend/prisma/migrations backend/tests/schemaCollectPlan.test.ts
git commit -m "feat: add collect plan and kanban scan trace schema"
```

---

### Task 2: Master qty-per-kanban single resolver

**Files:**
- Create: `backend/src/lib/kanbanMaster.ts`
- Modify: `backend/src/lib/kanbanQtySync.ts`
- Modify: `backend/src/lib/scan.ts`
- Modify: `backend/src/routes/master.ts` (where qty/packaging sync is handled)
- Test: `backend/tests/kanbanMaster.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { resolveQtyPerKanban, calcPlanKanban } = await import('../src/lib/kanbanMaster.js')

test('calcPlanKanban uses ceil and master qty', () => {
  assert.equal(calcPlanKanban(39, 39), 1)
  assert.equal(calcPlanKanban(78, 39), 2)
  assert.equal(calcPlanKanban(40, 39), 2)
})

test('resolveQtyPerKanban prefers KanbanPartConfig quantity', () => {
  const qty = resolveQtyPerKanban({ kanbanConfigQty: 39, stockPackaging: 20, partPackaging: 10 })
  assert.deepEqual(qty, { value: 39, source: 'KanbanPartConfig.quantity', mismatches: [] })
})
```

- [ ] **Step 2: Run red**

Run: `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/kanbanMaster.test.ts`
Expected: FAIL module missing.

- [ ] **Step 3: Implement minimal resolver**

```ts
export interface QtySources {
  kanbanConfigQty?: number | null
  stockPackaging?: number | null
  partPackaging?: number | null
}

export function resolveQtyPerKanban(sources: QtySources) {
  const value = sources.kanbanConfigQty ?? sources.partPackaging ?? sources.stockPackaging
  if (!value || value < 1) throw new Error('Qty per kanban master tidak ditemukan.')
  const mismatches: string[] = []
  for (const [name, candidate] of Object.entries(sources)) {
    if (candidate && candidate !== value) mismatches.push(name)
  }
  return { value, source: 'KanbanPartConfig.quantity', mismatches }
}

export function calcPlanKanban(planPcs: number, qtyPerKanban: number): number {
  if (planPcs < 1 || qtyPerKanban < 1) throw new Error('Qty plan/kanban tidak valid.')
  return Math.ceil(planPcs / qtyPerKanban)
}
```

- [ ] **Step 4: Wire resolver into scan/plan paths**

- In `scan.ts`, replace direct `config.quantity` comparisons with resolver-aware check; keep validation strict.
- In plan creation/update, compute `planKanban` from resolver and store `qtyPerKanbanAtPlan`.
- Add mismatch report helper; do not silently change historical plans.

- [ ] **Step 5: Run green**

Run: `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/kanbanMaster.test.ts tests/kanbanQtySync.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/kanbanMaster.ts backend/src/lib/kanbanQtySync.ts backend/src/lib/scan.ts backend/src/routes/master.ts backend/tests/kanbanMaster.test.ts
git commit -m "feat: centralize kanban qty master resolution"
```

---

### Task 3: Kanban QR payload requires kanbanId

**Files:**
- Modify: `backend/src/lib/scan.ts`
- Modify: `frontend/src/lib/kanbanBarcode.ts`
- Modify: `frontend/src/lib/kanbanLabelImage.ts`
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Modify: `frontend/src/pages/master/KanbanConfigPage.tsx`
- Modify: `frontend/src/pages/settings/PrintingPage.tsx`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Test: `backend/tests/qrPartNumberScan.test.ts`, `backend/tests/scan.test.ts`, `frontend/tests/kanbanLabelPreview.test.ts`

- [ ] **Step 1: Write failing tests**

Backend (`backend/tests/scan.test.ts` add):

```ts
test('kanban payload without kanbanId is rejected', async () => {
  const payload = JSON.stringify({ version: 1, partNumber: 'P1', model: 'M1', line: 'L1', qty: 1, operator: 'O', shift: 1, storeLocation: 'S', kanbanType: 'KD', partType: 'Assy', process: 'W', nextProcess: 'N' })
  const result = await createProductionScanRequest(payload, actor)
  assert.equal(result.ok, false)
  assert.equal(result.status, 422)
  assert.match(result.message, /kanbanId/)
})
```

Frontend (`frontend/tests/kanbanLabelPreview.test.ts` update): QR value must encode payload containing `kanbanId`, not only part number.

- [ ] **Step 2: Run red**

Run:
- `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/scan.test.ts tests/qrPartNumberScan.test.ts`
- frontend test command used by repo for these tests (node/tsx/vitest as configured; confirm before running).

Expected: FAIL on missing `kanbanId`.

- [ ] **Step 3: Implement payload change**

Backend schema:

```ts
const kanbanBarcodeSchema = z.object({
  version: z.literal(1),
  kanbanId: z.string().min(8).max(128),
  // existing fields...
})
```

Old payload missing `kanbanId`: return 422 with message `Kanban lama tanpa kanbanId. Cetak ulang kanban.`

Frontend QR value:

```ts
export function kanbanQrValue(data: KanbanLabelData): string {
  return data.payload
}
```

Ensure printed payload includes `kanbanId` generated at print/generate time (`crypto.randomUUID()` with fallback). Preview payloads must also include `kanbanId` or be clearly marked preview-only; production scan must reject preview cards if `preview` flag is present.

- [ ] **Step 4: Update print route to be source of truth**

In `backend/src/routes/production.ts` print handler, include `kanbanId` in `barcodePayload` and persist it to `CompletedBox.kanbanId`. Prefer `kanbanId = randomUUID()` server-side so physical card identity is authoritative.

- [ ] **Step 5: Run green**

Run targeted backend/frontend tests for scan/label/print. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/scan.ts backend/src/routes/production.ts frontend/src/lib/kanbanBarcode.ts frontend/src/lib/kanbanLabelImage.ts frontend/src/components/ui/KanbanLabelPreview.tsx frontend/src/pages/master/KanbanConfigPage.tsx frontend/src/pages/settings/PrintingPage.tsx frontend/src/pages/production/ProductionQueuePage.tsx backend/tests/scan.test.ts frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: require kanbanId in kanban qr payload"
```

---

### Task 4: Shift target resolver from ShiftConfig

**Files:**
- Create: `backend/src/lib/collectShift.ts`
- Modify: `backend/src/lib/allocation.ts` or reuse helpers carefully
- Test: `backend/tests/collectShift.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveCollectTargetShift } from '../src/lib/collectShift.js'

const shifts = [
  { name: 'Shift 1', active: true, start: '07:00', end: '15:00', breakStart: '12:00', breakEnd: '13:00', maxOvertimeMinutes: 0 },
  { name: 'Shift 2', active: true, start: '15:00', end: '23:00', breakStart: '18:00', breakEnd: '19:00', maxOvertimeMinutes: 0 },
]

test('shift 1 scan targets shift 2 same day', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), shifts) // 09:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('shift 2 scan targets shift 1 next day', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T10:00:00.000Z'), shifts) // 17:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-01' })
})

test('outside active shift window is rejected', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T17:30:00.000Z'), shifts) // 00:30 Jakarta
  assert.equal(result.ok, false)
})
```

- [ ] **Step 2: Run red**

Run: `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/collectShift.test.ts`
Expected: FAIL module missing.

- [ ] **Step 3: Implement minimal resolver**

Rules:
- Use Jakarta time (`Asia/Jakarta`) consistently.
- Resolve source shift by checking active `ShiftConfig` windows including break/overtime policy already used by system; if ambiguous, reject clearly.
- Map: source 1 -> target 2 same date; source 2 -> target 1 next date.
- Outside window -> `{ ok:false, status:400, message:... }`.

- [ ] **Step 4: Run green**

Run same test. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/collectShift.ts backend/tests/collectShift.test.ts
git commit -m "feat: resolve collect scan target shift"
```

---

### Task 5: Assy collect scan creates QueueItem directly

**Files:**
- Modify: `backend/src/lib/scan.ts`
- Modify: `backend/src/lib/scanProcess.ts`
- Modify: `backend/src/lib/queue.ts`
- Modify: `backend/src/lib/scanPending.ts`
- Modify: `backend/src/routes/scan.ts` (if event/payload shape changes)
- Test: `backend/tests/scanCollect.test.ts`, update `backend/tests/scanProcess.test.ts`, `backend/tests/scanPending.test.ts`

- [ ] **Step 1: Write failing integration/unit tests**

`backend/tests/scanCollect.test.ts` should cover:

```ts
test('valid assy collect scan creates QueueItem directly and no pending ProductionRequest', async () => { ... })
test('same kanbanId second scan returns 409 and creates nothing extra', async () => { ... })
test('different kanbanId same part creates separate QueueItems', async () => { ... })
test('over plan scan is accepted with planStatus over_plan', async () => { ... })
test('scan without matching plan is accepted with planStatus unplanned', async () => { ... })
```

Use real DB public schema with isolated test data (unique part numbers/prefixes) and cleanup in `finally`.

- [ ] **Step 2: Run red**

Run: `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/scanCollect.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimal flow**

In `scan.ts`, for Assy payload with `kanbanId`:
- reject missing/invalid `kanbanId`.
- resolve target shift/date via `collectShift`.
- lock by `kanbanId` (advisory lock hashtext) and check existing accepted/active traces.
- find active CollectPlan by unique key (`collectDate,targetShift,line,partNumber`).
- compute normal/over/unplanned.
- in transaction: update plan counters, create `KanbanScanEvent`, create `QueueItem`, create audit log; no `ProductionRequest` pending.
- return value includes `queueItemId`, `requestCode`/scan code, `planStatus`.

In `scanProcess.ts`, publish SSE only after helper returns success. No publish on 409/4xx/replay.

- [ ] **Step 4: Update pending semantics**

Decide and encode: new Assy auto-queue items are queue work. `getScanPendingCounts().assy` should count waiting/running Assy QueueItems from this flow (excluding complete). Keep Sub Assy rule excluding `AUTO-`. Update tests accordingly.

- [ ] **Step 5: Run green**

Run:
- `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/scanCollect.test.ts tests/scanProcess.test.ts tests/scanPending.test.ts tests/scan.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/scan.ts backend/src/lib/scanProcess.ts backend/src/lib/scanPending.ts backend/src/lib/queue.ts backend/src/routes/scan.ts backend/tests/scanCollect.test.ts backend/tests/scanProcess.test.ts backend/tests/scanPending.test.ts
git commit -m "feat: auto-create assy queue items from collect scans"
```

---

### Task 6: CollectPlan API

**Files:**
- Create: `backend/src/lib/collectPlan.ts`
- Modify: `backend/src/routes/production.ts`
- Modify: `frontend/src/lib/productionApi.ts`
- Test: `backend/tests/collectPlanRoute.test.ts`

- [ ] **Step 1: Write failing route tests**

Cover:
- create plan with `planPcs`, server computes `planKanban` and stores `qtyPerKanbanAtPlan`.
- unique key conflict returns 409.
- list returns planned/scanned/remaining/over.
- update recalculates kanban only through explicit rule; historical snapshot preserved unless explicit recalc endpoint chosen.

- [ ] **Step 2: Run red**

Run: `cd backend; $env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; .\node_modules\.bin\tsx --test tests/collectPlanRoute.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimal endpoints**

Add routes under production router:

```ts
router.get('/collect-plans', authenticate, requireRole('admin', 'leader', 'management'), ...)
router.post('/collect-plans', authenticate, requireRole('admin', 'leader'), ...)
router.patch('/collect-plans/:id', authenticate, requireRole('admin', 'leader'), ...)
router.delete('/collect-plans/:id', authenticate, requireRole('admin', 'leader'), ...)
```

Validation:
- `collectDate` required date.
- `collectShift` 1|2.
- `line`, `partNumber` required.
- `planPcs > 0`.
- `deliveryDate?`, `period? 1..16`, `note?`.
- model from master part; qty per kanban from resolver.

- [ ] **Step 4: Run green**

Run targeted route tests. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/collectPlan.ts backend/src/routes/production.ts backend/tests/collectPlanRoute.test.ts frontend/src/lib/productionApi.ts
git commit -m "feat: add collect plan CRUD endpoints"
```

---

### Task 7: CollectPlan admin UI

**Files:**
- Create: `frontend/src/pages/production/CollectPlanPage.tsx`
- Modify: `frontend/src/data/navigation.ts`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/lib/productionApi.ts`
- Test: `frontend/tests/collectPlanPage.test.ts` (or repo-equivalent UI smoke/source test)

- [ ] **Step 1: Write failing UI test**

Assert page renders key fields and columns:
- inputs: collect date, delivery date, period, shift, line, part, plan pcs.
- table: plan pcs/kanban, scanned, remaining, over, status.
- navigation contains Collect Plan entry for admin/leader as decided.

- [ ] **Step 2: Run red**

Run frontend targeted test command. Expected: FAIL.

- [ ] **Step 3: Implement minimal page**

UI behavior:
- Admin inputs `planPcs`; show computed `planKanban` preview from selected part master qty.
- Save/list/edit/close/cancel plan.
- Show counters and over/unplanned badges from API.
- Keep existing visual style/components (`PageHeader`, `DataTable`, `Field`, etc.).

- [ ] **Step 4: Run green**

Run targeted frontend tests. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/production/CollectPlanPage.tsx frontend/src/data/navigation.ts frontend/src/App.tsx frontend/src/lib/productionApi.ts frontend/tests/collectPlanPage.test.ts
git commit -m "feat: add collect plan admin page"
```

---

### Task 8: Print and scan compatibility transition

**Files:**
- Modify: `backend/src/routes/production.ts`
- Modify: `backend/src/lib/scan.ts`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Modify: `frontend/src/pages/master/KanbanConfigPage.tsx`
- Test: `backend/tests/scanCollect.test.ts`, `frontend/tests/kanbanLabelPreview.test.ts`

- [ ] **Step 1: Write failing tests**

- New print output contains `kanbanId` and master-synced qty/fields.
- Old card without `kanbanId` rejected with clear reprint message.
- Reprinted card gets new `kanbanId` and can be scanned as that card.

- [ ] **Step 2: Run red**

Run targeted tests. Expected: FAIL.

- [ ] **Step 3: Implement minimal compatibility**

- Printing always generates server-side `kanbanId` and current master snapshot fields.
- Scan rejects old payloads missing `kanbanId`.
- UI copy explains: "Cetak ulang kanban lama untuk aktivasi scan collect baru."

- [ ] **Step 4: Run green**

Run targeted tests. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/routes/production.ts backend/src/lib/scan.ts frontend/src/pages/production/ProductionQueuePage.tsx frontend/src/pages/master/KanbanConfigPage.tsx backend/tests/scanCollect.test.ts frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: enforce kanban reprint for collect scan identity"
```

---

### Task 9: Dashboard/queue/reporting alignment

**Files:**
- Modify: `backend/src/lib/scanPending.ts`
- Modify: `backend/src/routes/dashboard.ts`
- Modify: `frontend/src/components/dashboard/ScanQueueStatus.tsx`
- Modify: `frontend/src/lib/dashboardScanState.ts`
- Modify: `frontend/src/pages/production/AssyQueuePage.tsx` / relevant queue views
- Test: `backend/tests/scanPending.test.ts`, `frontend/tests/dashboardRealtime.test.ts`

- [ ] **Step 1: Write failing tests**

- Assy pending count reflects auto-queued waiting/running Assy items as defined.
- Latest scan event includes new plan status/target shift when provided.
- UI can render over_plan/unplanned badges without crashing.

- [ ] **Step 2: Run red**

Run targeted tests. Expected: FAIL.

- [ ] **Step 3: Implement minimal alignment**

- Keep dashboard cards meaningful: Assy may represent waiting Assy queue items; document semantic change in code comment only where needed.
- Add `planStatus` badge in queue/collect exception views.
- Do not break existing SSE snapshot shape; extend additively.

- [ ] **Step 4: Run green**

Run targeted tests. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scanPending.ts backend/src/routes/dashboard.ts frontend/src/components/dashboard/ScanQueueStatus.tsx frontend/src/lib/dashboardScanState.ts frontend/tests/dashboardRealtime.test.ts backend/tests/scanPending.test.ts
git commit -m "feat: align dashboard and queue with collect plan status"
```

---

### Task 10: Verification and smoke

**Files:**
- Modify only if verification finds defects.

- [ ] **Step 1: Run backend targeted tests**

Run:
```powershell
cd backend
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
.\node_modules\.bin\tsx --test tests/collectShift.test.ts tests/collectPlan.test.ts tests/scanCollect.test.ts tests/scanProcess.test.ts tests/scanPending.test.ts tests/scan.test.ts tests/qrPartNumberScan.test.ts
```
Expected: PASS.

- [ ] **Step 2: Run backend full checks**

Run:
```powershell
cd backend
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npm test
npm run typecheck
npm run build
```
Expected: PASS.

- [ ] **Step 3: Run frontend checks**

Run:
```powershell
cd frontend
npm test --if-present
npm run typecheck
npm run build
```
Expected: PASS, or report exact unavailable script.

- [ ] **Step 4: Smoke in real local app (no trial ports)**

- Start backend/frontend on normal dev ports if needed (`4000/5173` as configured; note 5173 may be occupied by other app - ask before killing/changing).
- Login admin `admin/wpc123`.
- Create CollectPlan row.
- Print/generate new kanban with `kanbanId`.
- Scan once: QueueItem created, plan scanned increments.
- Scan same card: rejected 409.
- Scan different card same part over plan: accepted, `over_plan`.
- Confirm no GitHub push commands used.

- [ ] **Step 5: Record evidence**

Update `.superpowers/sdd/...` or report with commands, pass/fail, and residual risks. Do not claim physical scanner test.

- [ ] **Step 6: Commit verification fixes only if needed**

```bash
git add <exact files>
git commit -m "fix: resolve collect plan verification regressions"
```

## Notes for Implementer

- `ProductionRequest` old pending Assy flow is legacy compatibility; new Assy collect scan should not depend on it. Do not silently delete historical rows.
- If `QueueItem.kanbanId` unique partial index blocks old nulls, ensure migration uses `WHERE kanbanId IS NOT NULL`.
- Keep scan payload canonicalization stable; include `kanbanId` in canonical form used for dedup/audit.
- `scanPending.ts` currently counts pending Assy `ProductionRequest`. After auto-queue change, redefine Assy count intentionally and update dashboard labels/tests in same change.
- Any master-data duplicate cleanup must be auditable; prefer report + explicit sync, not hidden destructive mutation.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-11-30-collect-plan-auto-queue.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration.

**2. Inline Execution** - Execute tasks in this session using executing-plans, checkpointed batches.

Which approach?