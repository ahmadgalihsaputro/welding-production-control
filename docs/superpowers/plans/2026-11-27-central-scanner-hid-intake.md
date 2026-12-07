# Central Scanner HID Intake Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make paired scanners send QR results from any active WPC page through the existing Device Management pairing and `POST /api/scan`.

**Architecture:** A global HID keydown listener in `AppShell` recognizes the `SCN-...|` prefix and POSTs the raw code to `/api/scan`. Backend keeps sole ownership of pairing validation, `lastSeen`, QR routing, and adds a short-window deterministic idempotency key for supplier scans. Device Management keeps its existing data model; only copy changes.

**Tech Stack:** TypeScript, Express, Prisma, React, Vite, `node:test`, `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-27-central-scanner-hid-intake-design.md`

## Global Constraints

- Work only in `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Use `postgresql://postgres:123456@localhost:5432/wpc?schema=public` for backend tests.
- Do not use `wpc_audit`, port `4100`, port `5123`, worktrees, or trial branches.
- Do not push to GitHub. Local commits are allowed.
- TDD order: write failing test, run it red, implement minimal code, run it green, commit.
- Do not add a menu, page, scanner-specific route, scanner UI, database column, or migration.
- Do not change `POST /api/scan` to public. JWT and `scanRoles` remain.
- Pairing code remains the scanner credential. No fallback to device id, name, or location.
- `Device.status` remains administrative activation. `Device.lastSeen` remains detected activity.
- Listener sends raw `code` including prefix. It does not send `pairingCode` or `idempotencyKey`.
- Backend splits the prefix with existing `splitScanCode`.
- Do not change Supplier Queue manual form behavior.
- Do not change Master Part, Master Kanban, QR validation, stock movement, or production dedupe rules.

## Review Focus

- Supplier duplicate from Enter held down or two tabs: same QR in the same two-second bucket must create one `MaterialRequest`. Test: Task 1 helper tests plus Task 2 route source assertions.
- Normal typing that slowly produces `SCN-...|` or uses Ctrl/Alt/Meta/IME must not scan. Test: Task 3 detector tests.
- HID scan while Supplier Queue input is focused must not leave prefix text behind and must not submit the page form twice. Test: Task 3 candidate-end test and Task 4 hook/AppShell source assertions.
- Invalid, unregistered, offline, or maintenance pairing must still be rejected by backend and must not update `lastSeen`. Test: Task 2 source assertions for pairing query and error string.
- QR destination must remain backend-decided. No page may force Supplier Queue. Test: Task 2 source assertion for `resolveKanbanScanCode` and absence of manual destination override.

---

### Task 1: Backend HID idempotency helper

**Files:**
- Modify: `backend/src/lib/scan.ts`
- Test: `backend/tests/scanIdempotency.test.ts` (new)

**Interfaces:**
- Consumes: `createHash` from `node:crypto`, already imported in `backend/src/lib/scan.ts`.
- Produces: `deriveHidIdempotencyKey(input: { actorId: string; pairingCode: string | null; code: string; now: number; bucketMs?: number }): string`. Default `bucketMs` is `2000`. Return is a 64-character SHA-256 hex string.

- [ ] **Step 1: Write the failing test**

Create `backend/tests/scanIdempotency.test.ts`:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:postgres@localhost:5432/wpc?schema=public'

const { deriveHidIdempotencyKey } = await import('../src/lib/scan.js')

const base = {
  actorId: 'user-1',
  pairingCode: 'SCN-D5885F64',
  code: ' P-1 ',
  now: 10_000,
}

test('HID idempotency key is stable inside one bucket', () => {
  assert.equal(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, now: 10_999 }),
  )
})

test('HID idempotency key changes in the next bucket', () => {
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, now: 12_000 }),
  )
})

test('HID idempotency key normalizes code but separates actor, pairing, and code', () => {
  assert.equal(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, code: 'p-1' }),
  )
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, actorId: 'user-2' }),
  )
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, pairingCode: 'SCN-OTHER123' }),
  )
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, code: 'P-2' }),
  )
  assert.match(deriveHidIdempotencyKey(base), /^[a-f0-9]{64}$/)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; npx --no-install tsx --test tests/scanIdempotency.test.ts`

Expected: FAIL because `deriveHidIdempotencyKey` is not exported.

- [ ] **Step 3: Implement `deriveHidIdempotencyKey`**

In `backend/src/lib/scan.ts`, export the exact signature from Interfaces. Hash this exact order with SHA-256 hex:

`actorId`, newline, `pairingCode ?? ''`, newline, `code.trim().toUpperCase()`, newline, `Math.floor(now / bucketMs)`.

Use `createHash` already imported at line 1. Do not call `Date.now()` inside the function.

- [ ] **Step 4: Run the test to verify it passes**

Run: `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; npx --no-install tsx --test tests/scanIdempotency.test.ts`

Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scan.ts backend/tests/scanIdempotency.test.ts
git commit -m "feat: derive supplier scan idempotency key"
```

---

### Task 2: Backend route uses derived key for supplier scans

**Files:**
- Modify: `backend/src/routes/scan.ts:102-110`
- Test: `backend/tests/scanRoute.test.ts` (new)

**Interfaces:**
- Consumes: `deriveHidIdempotencyKey` from Task 1 and existing `scopedIdempotencyKey`.
- Produces: supplier branch sends an `idempotencyKey` even when body and header omit one. Explicit client keys keep priority.

- [ ] **Step 1: Write the failing characterization test**

Create `backend/tests/scanRoute.test.ts`:

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/routes/scan.ts', import.meta.url), 'utf8')

test('supplier scan derives an idempotency key when client omits one', () => {
  assert.ok(source.includes('deriveHidIdempotencyKey'))
  assert.ok(source.includes("pairingCode: device.pairingCode"))
  assert.ok(source.includes('now: Date.now()'))
  assert.ok(source.includes('scopedIdempotencyKey(req.user!, scanned.code, supplierKey)'))
})

test('scan route keeps backend pairing, lastSeen, and QR routing', () => {
  assert.ok(source.includes("where: { type: 'Scanner', pairingCode, status: 'online' }"))
  assert.ok(source.includes('lastSeen: new Date()'))
  assert.ok(source.includes('Scanner ${pairingCode} belum terdaftar atau tidak online di Device Management.'))
  assert.ok(source.includes('resolveKanbanScanCode(scanned.code)'))
  assert.ok(source.includes("destination: 'supplier'"))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; npx --no-install tsx --test tests/scanRoute.test.ts`

Expected: FAIL because derived-key statements do not exist yet.

- [ ] **Step 3: Wire the derived key**

In `backend/src/routes/scan.ts`, replace the supplier key block with this exact order:

1. Keep `headerKey` validation unchanged.
2. `const providedKey = body.idempotencyKey ?? headerKey`
3. `const supplierKey = providedKey ?? deriveHidIdempotencyKey({ actorId: req.user!.id, pairingCode: device.pairingCode, code: scanned.code, now: Date.now() })`
4. `const idempotencyKey = scopedIdempotencyKey(req.user!, scanned.code, supplierKey)`
5. Keep `createSupplierQueueRequest(scanned.code, actor, undefined, idempotencyKey)` unchanged.

Add `deriveHidIdempotencyKey` to the existing import from `../lib/scan.js`. Do not change pairing, `lastSeen`, role checks, `resolveKanbanScanCode`, or the production branch.

- [ ] **Step 4: Run the test to verify it passes**

Run: `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; npx --no-install tsx --test tests/scanRoute.test.ts`

Expected: PASS, 2 tests.

- [ ] **Step 5: Run backend typecheck**

Run: `npm run typecheck` in `backend`.

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/routes/scan.ts backend/tests/scanRoute.test.ts
git commit -m "feat: derive supplier scan idempotency in route"
```

---

### Task 3: Frontend HID scanner detector

**Files:**
- Create: `frontend/src/lib/scannerHid.ts`
- Test: `frontend/tests/scannerHid.test.ts` (new)

**Interfaces:**
- Consumes: no runtime dependency.
- Produces:

```ts
export interface HidScanKeyEvent {
  key: string
  isComposing?: boolean
  keyCode?: number
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
  preventDefault(): void
  stopPropagation(): void
}

export interface HidScannerOptions {
  onScan(code: string): void
  onCandidateStart(): void
  onCandidateEnd(committed: boolean): void
  now?(): number
}

export interface HidScanner {
  handleKeyDown(event: HidScanKeyEvent): void
  reset(): void
}

export function createHidScanner(options: HidScannerOptions): HidScanner
```

Also export `SCAN_PREFIX_PATTERN`, `SCAN_TERMINATOR = 'Enter'`, `HID_INTER_KEY_MS = 40`, `HID_IDLE_RESET_MS = 150`, `HID_MIN_CODE_LENGTH = 8`, and `HID_MAX_CODE_LENGTH = 2048`.

- [ ] **Step 1: Write the failing detector tests**

Create `frontend/tests/scannerHid.test.ts` with this harness:

```ts
let preventCount = 0
let stopCount = 0

function key(key: string, overrides: Partial<HidScanKeyEvent> = {}) {
  return {
    key,
    preventDefault() {
      preventCount += 1
    },
    stopPropagation() {
      stopCount += 1
    },
    ...overrides,
  } satisfies HidScanKeyEvent
}
```

Reset `preventCount` and `stopCount` at the start of each test.

Tests and assertions:

1. `fast prefix and Enter emits one scan`: use `now = () => 1000`; feed `'S','C','N','-','D','5','8','8','5','F','6','4','|','P','N','-'`, then `key('Enter')`; assert `onScan` called once with `'SCN-D5885F64|PN-'`, `onCandidateStart` called once, `onCandidateEnd(true)` called once, `preventCount > 0`, and `stopCount > 0`.
2. `slow characters do not scan`: feed the same characters with `now` increasing by `60` ms each; assert `onScan` not called.
3. `Enter without prefix does not scan`: feed `'P','N','-','1'` fast then Enter; assert `onScan` not called and `onCandidateStart` not called.
4. `IME and modifier events are ignored`: feed valid fast sequence with one char carrying `isComposing: true`, then feed a second sequence with `ctrlKey: true` on one char; assert no scan in both cases.
5. `idle resets candidate`: feed `'S','C','N','-'` at `1000`, then `'D','5'` at `2000`, then `'|','P','N','-','1'` at `2010`, then Enter; assert `onScan` not called and `onCandidateEnd(false)` called.
6. `aborted candidate reports false`: feed `'S','C','N','-'`, then `key('Escape')`; assert `onCandidateEnd(false)` called and `onScan` not called.

- [ ] **Step 2: Run the test to verify it fails**

Run in `frontend`: `../backend/node_modules/.bin/tsx --test tests/scannerHid.test.ts`

Expected: FAIL because `frontend/src/lib/scannerHid.ts` does not exist.

- [ ] **Step 3: Implement `createHidScanner`**

In `frontend/src/lib/scannerHid.ts`:

- Buffer single-character keys. Before processing any key, reset when `now() - lastAt > HID_IDLE_RESET_MS`.
- Ignore events with `isComposing === true`, `keyCode === 229`, or any of `ctrlKey`, `altKey`, `metaKey`.
- Start a candidate only when the accumulated buffer still matches `/^SCN-[A-Z0-9-]*\|?/`.
- Call `onCandidateStart()` once when the buffer first becomes `SCN-`.
- Call `preventDefault()` on each buffered key after the candidate starts.
- Reject a candidate whose inter-key gap exceeds `HID_INTER_KEY_MS`, whose length exceeds `HID_MAX_CODE_LENGTH`, or which receives Backspace, Tab, Escape, or any non-Enter non-printable key. On rejection call `reset()` and `onCandidateEnd(false)`.
- On `SCAN_TERMINATOR`, accept only when the buffer matches `SCAN_PREFIX_PATTERN` and length is at least `HID_MIN_CODE_LENGTH`. Call `preventDefault()` and `stopPropagation()`, call `onScan(buffer)`, then `reset()` and `onCandidateEnd(true)`.
- `reset()` clears buffer and timing state without emitting `onCandidateEnd`.

- [ ] **Step 4: Run the test to verify it passes**

Run in `frontend`: `../backend/node_modules/.bin/tsx --test tests/scannerHid.test.ts`

Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/scannerHid.ts frontend/tests/scannerHid.test.ts
git commit -m "feat: add HID scanner prefix detector"
```

---

### Task 4: Frontend scan dedupe and global receiver

**Files:**
- Create: `frontend/src/lib/scanDedupe.ts`
- Create: `frontend/src/hooks/useGlobalScanReceiver.ts`
- Modify: `frontend/src/components/layout/AppShell.tsx`
- Test: `frontend/tests/globalScanReceiver.test.ts` (new)

**Interfaces:**
- Consumes: `createHidScanner` from Task 3 and `scanKanban`, `describeApiError` from existing API modules.
- Produces:

```ts
export function createScanDedupe(windowMs?: number, now?: () => number): {
  shouldIgnore(code: string): boolean
  reset(): void
}

export interface ScanFeedback {
  tone: 'success' | 'danger'
  message: string
}

export function useGlobalScanReceiver(): {
  feedback: ScanFeedback | null
  clearFeedback(): void
}
```

- [ ] **Step 1: Write the failing dedupe tests**

Create `frontend/tests/globalScanReceiver.test.ts`:

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { createScanDedupe } = await import('../src/lib/scanDedupe.js')
const appShell = readFileSync(new URL('../src/components/layout/AppShell.tsx', import.meta.url), 'utf8')
const hook = readFileSync(new URL('../src/hooks/useGlobalScanReceiver.ts', import.meta.url), 'utf8')

test('same scan code is ignored inside the dedupe window', () => {
  const dedupe = createScanDedupe(1500, () => 1000)
  assert.equal(dedupe.shouldIgnore(' SCN-D5885F64|PN-1 '), false)
  assert.equal(dedupe.shouldIgnore('scn-d5885f64|pn-1'), true)
})

test('same code after the window and a different code are allowed', () => {
  let now = 1000
  const dedupe = createScanDedupe(1500, () => now)
  assert.equal(dedupe.shouldIgnore('PN-1'), false)
  now = 2500
  assert.equal(dedupe.shouldIgnore('PN-1'), false)
  assert.equal(dedupe.shouldIgnore('PN-2'), false)
})

test('AppShell mounts the global receiver and renders feedback without a new menu', () => {
  assert.ok(appShell.includes('useGlobalScanReceiver()'))
  assert.ok(appShell.includes('<Callout'))
  assert.ok(!appShell.includes('Scanner Input'))
})

test('receiver posts raw code and blocks duplicate submissions', () => {
  assert.ok(hook.includes('scanKanban({ code: raw })'))
  assert.ok(hook.includes('busyRef'))
  assert.ok(hook.includes('dedupe.shouldIgnore(raw)'))
  assert.ok(!hook.includes('pairingCode:'))
  assert.ok(!hook.includes('idempotencyKey:'))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run in `frontend`: `../backend/node_modules/.bin/tsx --test tests/globalScanReceiver.test.ts`

Expected: FAIL because `scanDedupe.ts`, `useGlobalScanReceiver.ts`, and AppShell wiring do not exist.

- [ ] **Step 3: Implement `createScanDedupe`**

In `frontend/src/lib/scanDedupe.ts`, implement the exact signature. Normalize with `code.trim().toUpperCase()`. Store the last accepted normalized code and timestamp. `shouldIgnore` returns `true` only when normalized code equals the stored code and `now() - lastAt < windowMs`. Default `windowMs = 1500`; default `now = () => Date.now()`. `reset()` clears stored state.

- [ ] **Step 4: Implement `useGlobalScanReceiver`**

In `frontend/src/hooks/useGlobalScanReceiver.ts`:

- Keep `busyRef = useRef(false)` and `dedupeRef = useRef(createScanDedupe())`.
- Keep a `snapshotRef` holding `{ restore(): void } | null`.
- On `onCandidateStart`, capture the active `HTMLInputElement` or `HTMLTextAreaElement` value and selection into a restore closure. Do not capture `contenteditable`.
- On `onCandidateEnd`, call the restore closure unconditionally, then clear `snapshotRef`.
- On `onScan(raw)`: return if `busyRef.current` or `dedupeRef.current.shouldIgnore(raw)`. Set `busyRef.current = true`, clear feedback, call `scanKanban({ code: raw })`, set success feedback with `role`-compatible copy, and on error call `describeApiError(error, 'Scan kanban gagal disimpan.')` with danger tone. Reset `busyRef.current = false` in `finally`.
- Success message: `${result.request.partNumber}${result.request.line ? ` · ${result.request.line}` : ''} masuk ${destination} via ${result.device} (${result.request.code}).` Use the same destination labels as `SupplierQueuePage.tsx:105-110`.
- Mount the listener with `window.addEventListener('keydown', handler, true)` and remove it with the same capture flag in cleanup.
- Return `{ feedback, clearFeedback }`.

- [ ] **Step 5: Wire `AppShell`**

In `frontend/src/components/layout/AppShell.tsx`:

- Import `Callout` and `useGlobalScanReceiver`.
- Call `const { feedback, clearFeedback } = useGlobalScanReceiver()`.
- Render feedback between `<ModuleTabs />` and `<Outlet />`:
  - success: `<Callout tone="success" role="status">` is not supported by `Callout`, so wrap `<Callout tone="success">` in `<div role="status" aria-live="polite">`.
  - danger: `<Callout tone="danger" title="Scan gagal">` and a `Button` or plain close control that calls `clearFeedback`.
- Do not add a route, menu item, or input.

- [ ] **Step 6: Run the test to verify it passes**

Run in `frontend`: `../backend/node_modules/.bin/tsx --test tests/globalScanReceiver.test.ts`

Expected: PASS, 4 tests.

- [ ] **Step 7: Run frontend typecheck**

Run in `frontend`: `npm run typecheck`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/lib/scanDedupe.ts frontend/src/hooks/useGlobalScanReceiver.ts frontend/src/components/layout/AppShell.tsx frontend/tests/globalScanReceiver.test.ts
git commit -m "feat: add global scanner HID receiver"
```

---

### Task 5: Device Management and README copy alignment

**Files:**
- Modify: `frontend/src/pages/users/DevicesPage.tsx:295,319,345,350-354`
- Modify: `backend/README.md:95,102-104,165-174`
- Modify: `frontend/README.md:140`
- Test: `frontend/tests/deviceManagementScannerCopy.test.ts` (new)

**Interfaces:**
- Consumes: no new interface.
- Produces: Device Management describes status as administrative activation and `lastSeen` as detected scan activity.

- [ ] **Step 1: Write the failing copy tests**

Create `frontend/tests/deviceManagementScannerCopy.test.ts`:

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const devicesPage = readFileSync(new URL('../src/pages/users/DevicesPage.tsx', import.meta.url), 'utf8')
const backendReadme = readFileSync(new URL('../../backend/README.md', import.meta.url), 'utf8')
const frontendReadme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

test('scanner status action is activation, not a connection claim', () => {
  assert.ok(devicesPage.includes("device.type === 'Scanner'"))
  assert.ok(devicesPage.includes('Aktifkan'))
  assert.ok(devicesPage.includes('Nonaktifkan'))
  assert.ok(devicesPage.includes('status administratif'))
  assert.ok(devicesPage.includes('lastSeen'))
})

test('documentation does not claim login-free scanning', () => {
  assert.ok(!devicesPage.includes('tanpa login'))
  assert.ok(!backendReadme.includes('tanpa login'))
  assert.ok(!frontendReadme.includes('tanpa akun login'))
  assert.ok(backendReadme.includes('/api/scan'))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run in `frontend`: `../backend/node_modules/.bin/tsx --test tests/deviceManagementScannerCopy.test.ts`

Expected: FAIL because copy is unchanged.

- [ ] **Step 3: Update Device Management copy**

In `frontend/src/pages/users/DevicesPage.tsx`:

- Change the status button label to a ternary: for `device.type === 'Scanner'`, use `Nonaktifkan`/`Aktifkan`; keep `Disconnect`/`Connect` for other devices.
- Change the page subtitle so it says scanner scans do not require opening a queue page. Remove `tanpa login`.
- Change the Online KPI note to status administratif, not `Terhubung`.
- Change the pairing callout to state: status membuka penerimaan, `Terakhir aktif` adalah scan terakhir yang benar-benar diterima, and koneksi WiFi/Bluetooth/kabel tidak dibuktikan oleh tombol status.
- Keep pairing code display, copy button, and connection type labels unchanged.

- [ ] **Step 4: Update README copy**

In `backend/README.md` and `frontend/README.md`, replace login-free claims with: scan `/api/scan` memakai token pengguna aktif, pairing code scanner di prefix, dan backend menentukan tujuan QR. Keep endpoint path unchanged.

- [ ] **Step 5: Run the test to verify it passes**

Run in `frontend`: `../backend/node_modules/.bin/tsx --test tests/deviceManagementScannerCopy.test.ts`

Expected: PASS, 2 tests.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/users/DevicesPage.tsx backend/README.md frontend/README.md frontend/tests/deviceManagementScannerCopy.test.ts
git commit -m "docs: align scanner activation and pairing copy"
```

---

## Final verification (after all tasks)

- [ ] Backend full suite: `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'; npx --no-install tsx --test tests/*.test.ts` in `backend`. Expected: all pass.
- [ ] Backend typecheck: `npm run typecheck` in `backend`. Expected: PASS.
- [ ] Frontend full suite: `../backend/node_modules/.bin/tsx --test tests/*.test.ts` in `frontend`. Expected: all pass.
- [ ] Frontend typecheck: `npm run typecheck` in `frontend`. Expected: PASS.
- [ ] Frontend build: `npm run build` in `frontend`. Expected: PASS.
- [ ] `git diff --check` from repo root. Expected: no whitespace errors.
- [ ] `git status --porcelain` from repo root. Expected: clean.
- [ ] Live smoke with `admin` / `wpc123` on `http://127.0.0.1:5173/`: sign in, send `SCN-<registered>|<QR>` from a non-Supplier page, confirm success feedback and `Device.lastSeen` changes. Do not claim paper size, sheet count, or QR readability without physical evidence.
- [ ] Live negative smoke: unregistered prefix is rejected with the existing 403 message and `lastSeen` is unchanged.
- [ ] Live duplicate smoke: hold Enter on one supplier QR once; confirm one new waiting supplier request in that two-second window.
