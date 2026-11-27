# Wireless Scanner API and Real-Time Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make paired wireless scanners POST scans directly to WPC over LAN with device-only credentials, keep HID working through the same backend processor, and push committed scan results to an open dashboard.

**Architecture:** `POST /api/scan` accepts either a strict user JWT or, only when no Authorization header exists, a Device pairing code as a scan-only credential. One `processScanRequest` function validates pairing, updates `lastSeen`, routes QR, writes audit, and publishes an SSE event only after database commits. Dashboard opens an authenticated `fetch`-stream SSE connection, replaces state from an authoritative snapshot on reconnect, and refreshes pending counts on each new scan event. A hidden simulator page posts directly over Wi-Fi without a user token.

**Tech Stack:** TypeScript, Express, Prisma, React, Vite, Node `EventEmitter`, native `fetch` streams, `node:test`, `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-27-wireless-scanner-realtime-dashboard-design.md`

## Global Constraints

- Work only in `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Use `postgresql://postgres:123456@localhost:5432/wpc?schema=public` for backend tests.
- Do not use `wpc_audit`, port `4100`, port `5273`, worktrees, or trial branches.
- Do not push to GitHub. Local commits are allowed.
- TDD order: write failing test, run it red, implement minimal code, run it green, commit.
- Device Management remains the only scanner registry. No new scanner menu, page, supplier/assy scanner split, DB column, or migration.
- Pairing code remains the only device credential. No token, API key, session, or second credential system.
- Pairing code format is `SCN-XXXXXXXX`, unique, normalized with `trim()` + `toUpperCase()`.
- `Device.status: 'online'` is required. `lastSeen` is activity evidence.
- Pairing is required in both auth modes. User JWT does not replace scanner identity.
- `lastSeen` updates for any accepted pairing, including a JWT scan with a valid prefix.
- `source` from client is accepted but never trusted for routing, audit, or events.
- Backend derives `source`: no JWT → `wireless`; JWT + prefix → `hid`; JWT + body pairing only → `manual`.
- If prefix pairing and body pairing differ after normalization, reject with 400 before device lookup.
- If an Authorization header exists, JWT validation is mandatory. Invalid or expired JWT must never fall back to device auth.
- Device principal has scan-only rights. It cannot access read endpoints, SSE, Device Management, or other routes.
- `GET /api/scan/devices` is restricted to `leader` and `admin`; Device Management table shows masked pairing.
- `/api/scan/pending` counts authoritative pending work; Sub Assy counts main queue items only, excluding `AUTO-`.
- SSE emits only after successful commit. Rejections, duplicates, and idempotent replays emit nothing.
- SSE subscribes before taking the snapshot, then flushes buffered events after the snapshot frame.
- SSE snapshot replaces dashboard state. Event dedupe uses `requestCode` and `at`. Reconnect never appends old events.
- `HOST` defaults to `127.0.0.1`. LAN use requires explicit `HOST=0.0.0.0`. CORS remains explicit allowlist; no wildcard, no public internet exposure.
- Preserve HID behavior from commit `fed34f8`, including prefix detector, IME/modifier filters, dedupe, and feedback.
- Do not change Master Part, Master Kanban, QR validation, stock movement, or production dedupe rules.
- No physical scanner or camera claims. HP is only a temporary simulator.

## Review Focus

1. Invalid JWT header with a valid pairing code must return 401 and never fall back to wireless auth. Test: Task 2 middleware fake-auth test.
2. Conflicting prefix/body pairing must return 400 before any device lookup or `lastSeen` update. Test: Task 1 conflict test plus Task 2 middleware test.
3. SSE event must fire only after DB commit and must not fire for duplicate or replay. Test: Task 3 deferred-promise and replay tests.
4. Reconnect must replace dashboard state from snapshot, ignore duplicate `requestCode` events, and ignore events older than `latest.at`. Test: Task 9 state-reducer tests.
5. Sub Assy pending count must count real queue work and exclude auto-generated BOM items. Test: Task 4 query-argument tests.
6. Device credential must not grant access to non-scan endpoints or SSE. Test: Task 2 source/route assertions and Task 5 SSE auth assertion.
7. Pairing code must not appear in logs, URLs, rate-limit keys, error echoes, or frontend localStorage. Test: Task 1 normalization, Task 2 error assertions, Task 6 hash test, Task 10 simulator source assertions.

---

## File Structure

| File | Responsibility |
|---|---|
| `backend/src/lib/scanPrincipal.ts` | New. Pairing normalization, conflict selection, source derivation, principal types, authorization by principal. |
| `backend/src/middleware/scanAuth.ts` | New. Strict user auth or device-only auth for `POST /api/scan` only. |
| `backend/src/lib/scanProcess.ts` | New. Single scan processor used by wireless, HID, and manual calls. Publishes after commit. |
| `backend/src/lib/scanPending.ts` | New. Authoritative pending counts and latest-scan snapshot queries. |
| `backend/src/lib/scanEvents.ts` | New. In-memory event bus, SSE frame encoder, publish helper. |
| `backend/src/routes/scan.ts` | Modify. Use new middleware/processor; serve `/pending`, `/events`, and restricted `/devices`. |
| `backend/src/routes/production.ts` | Modify. Emit shared scan event after legacy committed scan. |
| `backend/src/lib/scan.ts` | Modify. Extend actor audit detail with `scannerDeviceId` and `source`. |
| `backend/src/middleware/rateLimit.ts` | Modify. Hash credential in scan rate-limit key. |
| `backend/src/routes/users.ts` | Modify. Normalize and validate saved pairing format. |
| `backend/src/config/env.ts`, `backend/src/server.ts` | Modify. Add `HOST`, default loopback, LAN opt-in. |
| `backend/README.md`, `frontend/README.md` | Modify. LAN, CORS, pairing auth, simulator, SSE instructions. |
| `frontend/src/lib/scanStream.ts` | New. Authenticated SSE fetch stream parser, reconnect, 401 handling. |
| `frontend/src/lib/dashboardScanState.ts` | New. Pure snapshot/event state reducer with requestCode dedupe. |
| `frontend/src/components/dashboard/ScanQueueStatus.tsx` | New. Small dashboard view for pending counts and latest part. |
| `frontend/src/pages/dashboard/DashboardPage.tsx` | Modify. Mount stream, apply state, refresh pending counts. |
| `frontend/src/lib/scannerSimulatorApi.ts` | New. Build and POST simulator payload without JWT. |
| `frontend/src/lib/barcodeDetector.ts` | New. Native `BarcodeDetector` capability wrapper. |
| `frontend/src/pages/tools/ScannerSimulatorPage.tsx` | New. Hidden HP trial page with manual input and optional camera. |
| `frontend/src/App.tsx` | Modify. Add unlinked simulator route outside `RequireAuth`. |
| `frontend/src/pages/users/DevicesPage.tsx` | Modify. Mask pairing in table; keep full code in admin edit form. |
| `frontend/src/lib/inventoryApi.ts` | Modify. Type `getScanPending()` result. |
| Backend tests | Add/extend `scanPrincipal`, `scanAuth`, `scanProcess`, `scanPending`, `scanEvents`, `rateLimit`, and existing scan route tests. |
| Frontend tests | Add/extend `scanStream`, `dashboardScanState`, simulator, dashboard, and device copy tests. |

---

### Task 1: Scan principal helpers

**Files:**
- Create: `backend/src/lib/scanPrincipal.ts`
- Test: `backend/tests/scanPrincipal.test.ts`

**Interfaces:**
- Consumes: `authorizeScanRole` and `scanRoles` from `backend/src/lib/scanAccess.ts`.
- Produces:
  - `type ScanSource = 'wireless' | 'hid' | 'manual'`
  - `interface ScanUserPrincipal { kind: 'user'; id: string; name: string; role: string; areas: AreaKey[]; scannerDeviceId?: string; source: ScanSource }`
  - `interface ScanDevicePrincipal { kind: 'device'; id: string; name: string; pairingCode: string; scannerDeviceId: string; source: ScanSource }`
  - `type ScanPrincipal = ScanUserPrincipal | ScanDevicePrincipal`
  - `normalizePairingCode(value: string | null | undefined): string | null`
  - `selectPairingCode(prefixCode: string | null, bodyCode: string | null): { ok: true; code: string | null } | { ok: false; status: number; message: string }`
  - `deriveScanSource(hasAuthorization: boolean, hasPrefix: boolean): ScanSource`
  - `authorizeScanPrincipal(principal: ScanPrincipal, partType: string | null): { ok: boolean; status?: number; message?: string }`

- [ ] **Step 1: Write failing tests**

Create `backend/tests/scanPrincipal.test.ts` with these assertions:

```ts
test('normalizes pairing code', () => {
  assert.equal(normalizePairingCode(' scn-d5885f64 '), 'SCN-D5885F64')
  assert.equal(normalizePairingCode('   '), null)
})

test('rejects prefix and body conflict', () => {
  const result = selectPairingCode('SCN-D5885F64', 'SCN-F5C46105')
  assert.deepEqual(result, {
    ok: false,
    status: 400,
    message: 'Pairing code pada prefix berbeda dengan pairing code di body.',
  })
})

test('accepts matching prefix and body after normalization', () => {
  assert.deepEqual(selectPairingCode(' scn-d5885f64 ', 'SCN-D5885F64'), {
    ok: true,
    code: 'SCN-D5885F64',
  })
})

test('selects one source and reports no pairing as null', () => {
  assert.deepEqual(selectPairingCode(null, 'SCN-D5885F64'), {
    ok: true,
    code: 'SCN-D5885F64',
  })
  assert.deepEqual(selectPairingCode('SCN-D5885F64', null), {
    ok: true,
    code: 'SCN-D5885F64',
  })
  assert.deepEqual(selectPairingCode(null, null), { ok: true, code: null })
})

test('derives source from transport, not client claim', () => {
  assert.equal(deriveScanSource(false, false), 'wireless')
  assert.equal(deriveScanSource(true, true), 'hid')
  assert.equal(deriveScanSource(true, false), 'manual')
})

test('device principal authorizes every QR destination but user roles stay scoped', () => {
  const device: ScanDevicePrincipal = {
    kind: 'device',
    id: 'device-1',
    name: 'Scanner HP',
    pairingCode: 'SCN-D5885F64',
    scannerDeviceId: 'device-1',
    source: 'wireless',
  }
  assert.equal(authorizeScanPrincipal(device, 'Assy').ok, true)
  assert.equal(authorizeScanPrincipal(device, 'Sub_Assy').ok, true)
  assert.equal(authorizeScanPrincipal(device, null).ok, true)
})
```

- [ ] **Step 2: Run the test**

Run:

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanPrincipal.test.ts
```

Expected: FAIL because `backend/src/lib/scanPrincipal.ts` does not exist.

- [ ] **Step 3: Implement the helpers**

Implement exact signatures above. For `authorizeScanPrincipal`, delegate user principals to `authorizeScanRole(principal.role, partType)` and return `{ ok: true }` for device principals. Conflict check must normalize both values before comparison and must not return a normalized code on mismatch. When only one value exists, return it; when neither exists, return `{ ok: true, code: null }`.

- [ ] **Step 4: Run the test**

Run the same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scanPrincipal.ts backend/tests/scanPrincipal.test.ts
git commit -m "feat: add scan principal helpers"
```

---

### Task 2: Strict scan authentication middleware

**Files:**
- Create: `backend/src/middleware/scanAuth.ts`
- Test: `backend/tests/scanAuth.test.ts`
- Modify: `backend/src/routes/scan.ts`

**Interfaces:**
- Consumes: `authenticate`, `requireRole` from `backend/src/middleware/auth.js`; `splitScanCode` from `backend/src/lib/scan.js`; helpers from Task 1.
- Produces:
  - `interface ScanRequest extends AuthenticatedRequest { scanPrincipal?: ScanPrincipal; scanPairingCode?: string }`
  - `interface ScanDeviceLike { id: string; name: string; type: string; status: string; pairingCode: string | null }`
  - `interface ScanAuthDeps { authenticateUser(req: ScanRequest, res: unknown, next: () => void): void; requireScanRole(req: ScanRequest, res: unknown, next: () => void): void; findDeviceByPairingCode(code: string): Promise<ScanDeviceLike | null> }`
  - `createScanAuth(deps: ScanAuthDeps): (req: ScanRequest, res: unknown, next: () => void) => void`
  - `authenticateScan` default instance using real auth and Prisma

- [ ] **Step 1: Write failing middleware tests**

Create `backend/tests/scanAuth.test.ts`. Use fake `req/res/next` objects. Assert:

```ts
test('invalid JWT header does not fall back to pairing', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: (_req, res) => {
      res.status = (code: number) => { assert.equal(code, 401); return res }
      res.json = () => res
    },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = { headers: { authorization: 'Bearer bad' }, body: { pairingCode: 'SCN-D5885F64', code: '5220BA42' } }
  middleware(req, fakeRes, fakeNext)
  assert.equal(deviceLookups, 0)
})

test('device mode resolves an online Scanner', async () => {
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => ({
      id: 'device-1', name: 'Scanner HP', type: 'Scanner',
      pairingCode: 'SCN-D5885F64', status: 'online',
    }),
  })
  const req = { headers: {}, body: { pairingCode: 'SCN-D5885F64', code: '5220BA42' } }
  middleware(req, fakeRes, fakeNext)
  await flush()
  assert.equal(req.scanPrincipal?.kind, 'device')
  assert.equal(req.scanPrincipal?.scannerDeviceId, 'device-1')
})

test('conflicting pairing is rejected before device lookup', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = {
    headers: {},
    body: { code: 'SCN-D5885F64|5220BA42', pairingCode: 'SCN-F5C46105' },
  }
  middleware(req, fakeRes, fakeNext)
  assert.equal(fakeRes.statusCode, 400)
  assert.equal(deviceLookups, 0)
})

test('JWT mode keeps user identity and resolves prefix device for lastSeen', async () => {
  const middleware = createScanAuth({
    authenticateUser: (req) => {
      req.user = { id: 'user-1', name: 'Operator', role: 'operator_assy' }
    },
    requireScanRole: () => {},
    findDeviceByPairingCode: async () => ({
      id: 'device-1', name: 'Scanner HP', type: 'Scanner',
      pairingCode: 'SCN-D5885F64', status: 'online',
    }),
  })
  const req = {
    headers: { authorization: 'Bearer valid' },
    body: { code: 'SCN-D5885F64|5220BA42' },
  }
  middleware(req, fakeRes, fakeNext)
  await flush()
  assert.equal(req.scanPrincipal?.kind, 'user')
  assert.equal(req.scanPrincipal?.scannerDeviceId, 'device-1')
  assert.equal(req.scanPrincipal?.source, 'hid')
})
```

Also add source assertions to `backend/tests/scanRoute.test.ts`:
- route uses `authenticateScan`
- route does not call `authenticate` directly on `POST /`
- only `POST /` uses `authenticateScan`; no other route references `scanPrincipal`
- route does not contain `Scanner ${pairingCode}` in error text
- `/devices` contains `requireRole('leader', 'admin')`

- [ ] **Step 2: Run the test**

Run:

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanAuth.test.ts tests/scanRoute.test.ts
```

Expected: FAIL because `createScanAuth` and route changes do not exist.

- [ ] **Step 3: Implement `createScanAuth`**

Behavior:
- Extract `prefixCode` with `splitScanCode(req.body.code)` and normalize `bodyCode` before branching.
- If `req.headers.authorization` exists, call `deps.authenticateUser` first. A failed JWT stops the chain; never call `findDeviceByPairingCode`. Only after valid JWT call `deps.requireScanRole`.
- After user role passes, call `selectPairingCode(prefixCode, bodyCode)`. Conflict sends 400. `code: null` sends 403 `Scan ditolak: kode pairing scanner wajib ada pada prefix barcode atau pilih scanner.`
- In JWT mode still call `deps.findDeviceByPairingCode(code)` to validate scanner identity. Require `type === 'Scanner'` and `status === 'online'`. Otherwise send 403 `Scanner tidak terdaftar atau tidak aktif di Device Management.` Set a user principal with `scannerDeviceId` from the Device and source from `deriveScanSource(true, Boolean(prefixCode))`.
- If no Authorization header, call `selectPairingCode(prefixCode, bodyCode)`. Conflict sends 400. Missing pairing sends 403 `Scanner tidak terdaftar atau tidak aktif di Device Management.` Then call `deps.findDeviceByPairingCode` with the same online Scanner checks. Set a device principal with `source: 'wireless'`.
- Do not update `lastSeen` here. Do not attach `req.user` for device mode.

Update `backend/src/routes/scan.ts`: replace `authenticate` + `requireRole` on `POST /` with `authenticateScan`; keep `scanLimiter` first; restrict `GET /devices` to `requireRole('leader', 'admin')`.

- [ ] **Step 4: Run the test**

Run the same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/middleware/scanAuth.ts backend/src/routes/scan.ts backend/tests/scanAuth.test.ts backend/tests/scanRoute.test.ts
git commit -m "feat: add strict scan authentication"
```

---

### Task 3: Single scan processor with commit-gated publish

**Files:**
- Create: `backend/src/lib/scanProcess.ts`
- Create: `backend/src/lib/scanEvents.ts` (minimal bus and `publishScanEvent` only)
- Create: `backend/tests/scanProcess.test.ts`
- Modify: `backend/src/lib/scan.ts`
- Modify: `backend/src/routes/scan.ts`
- Modify: `backend/src/routes/production.ts`

**Interfaces:**
- Consumes: Task 1 principal types; `resolveKanbanScanCode`, `createProductionScanRequest`, `createSupplierQueueRequest`, `deriveHidIdempotencyKey`, `scopedIdempotencyKey`, `splitScanCode` from `backend/src/lib/scan.js`; `publishScanEvent` from Task 5.
- Produces:
  - `type ScanEventSource = ScanSource | 'snapshot'`
  - `interface ScanEvent { destination: 'supplier' | 'assy' | 'sub-assy'; partNumber: string; requestCode: string; source: ScanEventSource; at: string }`
  - `interface ScanActor { id: string; name: string; kind: 'user' | 'device'; scannerDeviceId?: string; source: ScanSource }`
  - `interface ProcessScanInput { principal: ScanPrincipal; pairingCode: string; rawCode: string; source: ScanSource; idempotencyKey?: string; now: number }`
  - `type ScanOutcome = { ok: true; status: 201; destination: ScanEvent['destination']; device: string; request: unknown } | { ok: false; status: number; message: string }`
  - `interface ScanProcessDeps { updateLastSeen(deviceId: string, at: Date): Promise<void>; resolveCode(code: string): Promise<{ code: string; partType: string | null }>; authorize(principal: ScanPrincipal, partType: string | null): { ok: boolean; status?: number; message?: string }; createProduction(code: string, actor: ScanActor): Promise<{ ok: true; value: { code: string; partNumber: string } } | { ok: false; status: number; message: string }>; findSupplierByKey(key: string): Promise<{ code: string; partNumber: string } | null>; createSupplier(code: string, actor: ScanActor, idempotencyKey: string): Promise<{ ok: true; value: { code: string; partNumber: string } } | { ok: false; status: number; message: string }>; audit(actor: ScanActor, detail: string): Promise<void>; publish(event: ScanEvent): void }`
  - `processScanRequest(input: ProcessScanInput, deps?: ScanProcessDeps): Promise<ScanOutcome>`
  - Minimal `backend/src/lib/scanEvents.ts` in this task: shared `scanEventBus` with `subscribe(listener)` and `publish(event)`, plus `publishScanEvent(event)`. SSE encoding and HTTP route come in Task 5.

- [ ] **Step 1: Write failing tests**

Create `backend/tests/scanProcess.test.ts` with these assertions:

```ts
test('publishes production event only after create resolves', async () => {
  const published: ScanEvent[] = []
  let resolveCreate!: (value: unknown) => void
  const createPromise = new Promise((resolve) => { resolveCreate = resolve })
  const outcomePromise = processScanRequest(baseInput, {
    ...fakeDeps,
    createProduction: () => createPromise as never,
    publish: (event) => published.push(event),
  })
  await tick()
  assert.equal(published.length, 0)
  resolveCreate(createdProduction)
  const outcome = await outcomePromise
  assert.equal(outcome.ok, true)
  assert.equal(published.length, 1)
  assert.equal(published[0].requestCode, createdProduction.code)
})

test('duplicate production does not publish', async () => {
  const published: ScanEvent[] = []
  const outcome = await processScanRequest(baseInput, {
    ...fakeDeps,
    createProduction: () => ({ ok: false, status: 409, message: 'duplicate' }),
    publish: (event) => published.push(event),
  })
  assert.equal(outcome.ok, false)
  assert.deepEqual(published, [])
})

test('supplier replay does not publish', async () => {
  const published: ScanEvent[] = []
  const outcome = await processScanRequest(supplierInput, {
    ...fakeDeps,
    findSupplierByKey: async () => ({ code: 'SQ-REPLAY', partNumber: '5220BA42' }),
    createSupplier: () => { throw new Error('must not create') },
    publish: (event) => published.push(event),
  })
  assert.equal(outcome.ok, true)
  assert.deepEqual(published, [])
})

test('audit detail carries device id and derived source', async () => {
  const seen: string[] = []
  await processScanRequest(baseInput, {
    ...fakeDeps,
    audit: (_actor, detail) => seen.push(detail),
  })
  assert.match(seen[0], /scannerDeviceId=device-1/)
  assert.match(seen[0], /source=wireless/)
})

test('JWT scan with a valid prefix also updates scanner lastSeen', async () => {
  const seen: string[] = []
  const userInput = {
    ...baseInput,
    principal: {
      kind: 'user', id: 'user-1', name: 'Operator', role: 'operator_assy',
      scannerDeviceId: 'device-1', source: 'hid',
    },
  }
  await processScanRequest(userInput, {
    ...fakeDeps,
    updateLastSeen: async (deviceId) => seen.push(deviceId),
  })
  assert.deepEqual(seen, ['device-1'])
})
```

- [ ] **Step 2: Run the test**

Run:

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanProcess.test.ts
```

Expected: FAIL because `backend/src/lib/scanProcess.ts` does not exist.

- [ ] **Step 3: Implement the processor**

Implement `processScanRequest` with this order:
1. `splitScanCode(rawCode)` and `selectPairingCode(split.deviceCode, pairingCode)`; conflict returns 400 and missing pairing returns 403.
2. `deps.updateLastSeen(principal.scannerDeviceId, new Date(now))` whenever `scannerDeviceId` exists, before QR resolution.
3. `deps.resolveCode(split.code)`.
4. `deps.authorize(principal, partType)`.
5. Production branch: call `deps.createProduction`; on success call `deps.audit` with suffix ` | actorKind=<kind>; source=<source>` and append `; scannerDeviceId=<id>` only when present, then `deps.publish` with `at: new Date(now).toISOString()`.
6. Supplier branch: validate header key length as existing. Use `scopedIdempotencyKey` when an explicit key exists; otherwise derive with `deriveHidIdempotencyKey({ actorId: principal.id, pairingCode, code: split.code, now, bucketMs: 2000 })`. Call `deps.findSupplierByKey`. If an existing row is found, return 201 without audit or publish. Otherwise call `deps.createSupplier` with the scoped key, audit, publish.
7. All DB work must be awaited before `deps.publish`. Publish is the last successful action.

Modify `backend/src/lib/scan.ts`:
- Extend `ScanActor` with optional `scannerDeviceId?: string` and `source?: ScanSource`.
- Append the suffix above to both production and supplier `auditLog.create` detail strings. Do not add a column.
- Keep all validation and stock logic untouched.

Modify `backend/src/routes/scan.ts`:
- Replace inline processing with `processScanRequest({ principal: req.scanPrincipal!, pairingCode: req.scanPairingCode!, rawCode: body.code, source: req.scanPrincipal!.source, idempotencyKey: body.idempotencyKey ?? req.header('Idempotency-Key'), now: Date.now() })`.
- Send `res.status(outcome.status).json(...)`.

Modify `backend/src/routes/production.ts`:
- After existing committed legacy scan, call `publishScanEvent` with destination, partNumber, request code, `source: 'manual'`, and current timestamp. Do not alter legacy validation.

- [ ] **Step 4: Run the test**

Run the Task 3 test command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scanProcess.ts backend/src/lib/scanEvents.ts backend/src/lib/scan.ts backend/src/routes/scan.ts backend/src/routes/production.ts backend/tests/scanProcess.test.ts
git commit -m "feat: unify scan processing and commit gated events"
```

---

### Task 4: Authoritative pending counts and snapshot

**Files:**
- Create: `backend/src/lib/scanPending.ts`
- Test: `backend/tests/scanPending.test.ts`

**Interfaces:**
- Consumes: Prisma client from `backend/src/lib/prisma.js`; `ScanEvent` from Task 3.
- Produces:
  - `interface ScanPendingCounts { assy: number; subAssy: number; supplier: number }`
  - `interface ScanSnapshot { pending: ScanPendingCounts; latest: ScanEvent | null }`
  - `getScanPendingCounts(client = prisma): Promise<ScanPendingCounts>`
  - `getLatestScanEvent(client = prisma): Promise<ScanEvent | null>`
  - `getScanSnapshot(client = prisma): Promise<ScanSnapshot>`

- [ ] **Step 1: Write failing tests**

Create `backend/tests/scanPending.test.ts`. Use a fake client recording query arguments. Assert:

```ts
test('pending counts use authoritative status rules', async () => {
  const calls = createFakeClient({ assy: 2, subAssy: 3, supplier: 4 })
  const result = await getScanPendingCounts(calls as never)
  assert.deepEqual(result, { assy: 2, subAssy: 3, supplier: 4 })
  assert.deepEqual(calls.productionRequest.countArgs.where, { type: 'Assy', status: 'pending' })
  assert.deepEqual(calls.queueItem.countArgs.where.type, 'Sub_Assy')
  assert.deepEqual(calls.queueItem.countArgs.where.status, { in: ['waiting', 'running'] })
  assert.equal(calls.queueItem.countArgs.where.kanban.not.startsWith, 'AUTO-')
  assert.deepEqual(calls.materialRequest.countArgs.where, {
    kind: 'receiving', destination: 'Supplier', status: 'waiting',
  })
})

test('snapshot returns null latest when no request rows exist', async () => {
  const snapshot = await getScanSnapshot(fakeEmptyClient as never)
  assert.deepEqual(snapshot.pending, { assy: 0, subAssy: 0, supplier: 0 })
  assert.equal(snapshot.latest, null)
})

test('latest snapshot reads all three queue sources including queueItem', async () => {
  const client = createFakeClient({
    latestRows: [
      { table: 'productionRequest', code: 'SCAN-ASSY-1', partNumber: 'ASSY-1', type: 'Assy', createdAt: t1 },
      { table: 'materialRequest', code: 'SQ-SUP-1', partNumber: '5220BA42', createdAt: t2 },
      { table: 'queueItem', kanban: 'SCAN-SUB-1', partNumber: 'SUB-1', type: 'Sub_Assy', createdAt: t3 },
    ],
  })
  const latest = await getLatestScanEvent(client as never)
  assert.equal(latest?.requestCode, 'SCAN-SUB-1')
  assert.equal(latest?.destination, 'sub-assy')
  assert.equal(latest?.partNumber, 'SUB-1')
  assert.equal(latest?.source, 'snapshot')
})
```

- [ ] **Step 2: Run the test**

Run:

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanPending.test.ts
```

Expected: FAIL because `backend/src/lib/scanPending.ts` does not exist.

- [ ] **Step 3: Implement `scanPending.ts`**

Exact query rules:
- `assy`: `productionRequest.count({ where: { type: 'Assy', status: 'pending' } })`.
- `subAssy`: `queueItem.count({ where: { type: 'Sub_Assy', status: { in: ['waiting', 'running'] }, kanban: { not: { startsWith: 'AUTO-' } } } })`.
- `supplier`: `materialRequest.count({ where: { kind: 'receiving', destination: 'Supplier', status: 'waiting' } })`.
- `latest`: query recent rows from `productionRequest`, `materialRequest`, and `queueItem` where `type: 'Sub_Assy'` and `kanban` does not start with `AUTO-`. Map `productionRequest.type: 'Assy'` to `destination: 'assy'`, `queueItem.type: 'Sub_Assy'` to `destination: 'sub-assy'`, and material rows to `destination: 'supplier'`. Use `code` or `kanban` as `requestCode`, choose newest by `createdAt`, and set `source: 'snapshot'` as a marker, not an operator identity. Do not read pairing or audit credential text.

- [ ] **Step 4: Run the test**

Run the Task 4 command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scanPending.ts backend/tests/scanPending.test.ts
git commit -m "feat: add authoritative scan pending counts"
```

---

### Task 5: Event bus and SSE route

**Files:**
- Modify: `backend/src/lib/scanEvents.ts` (add SSE frame encoder; keep bus from Task 3)
- Modify: `backend/src/routes/scan.ts`
- Test: `backend/tests/scanEvents.test.ts`

**Interfaces:**
- Consumes: `ScanEvent` from Task 3; `getScanSnapshot` from Task 4.
- Produces:
  - `createScanEventBus(): { subscribe(listener: (event: ScanEvent) => void): () => void; publish(event: ScanEvent): void }`
  - `encodeSseFrame(name: string, data: unknown): string`
  - `scanEventBus`
  - `publishScanEvent(event: ScanEvent): void`

- [ ] **Step 1: Write failing tests**

Create `backend/tests/scanEvents.test.ts`:

```ts
test('bus fans out and unsubscribe stops delivery', () => {
  const bus = createScanEventBus()
  const seen: ScanEvent[] = []
  const off = bus.subscribe((event) => seen.push(event))
  const event = makeEvent()
  bus.publish(event)
  assert.deepEqual(seen, [event])
  off()
  bus.publish(event)
  assert.deepEqual(seen, [event])
})

test('SSE frame encodes event name and JSON data', () => {
  const frame = encodeSseFrame('scan', { requestCode: 'SCAN-1' })
  assert.match(frame, /^event: scan\n/)
  assert.match(frame, /data: \{"requestCode":"SCAN-1"\}\n\n$/)
})
```

Add source assertions to `backend/tests/scanRoute.test.ts`:
- `/events` uses `authenticate`
- `/events` sets `Content-Type` to `text/event-stream`
- `/events` subscribes before writing `snapshot`
- `/events` flushes buffered `scan` events after `snapshot`
- `/events` does not accept `pairingCode`

- [ ] **Step 2: Run the test**

Run:

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanEvents.test.ts tests/scanRoute.test.ts
```

Expected: FAIL because `encodeSseFrame` and `/events` route do not exist yet.

- [ ] **Step 3: Implement event bus and route**

Behavior:
- Extend the Task 3 bus file; do not recreate `scanEventBus` or `publishScanEvent`.
- Bus uses Node `EventEmitter` with a generous listener limit and returns an unsubscribe function.
- `publishScanEvent` delegates to the shared bus.
- `GET /events` chain: `authenticate` only; no device credential. Set SSE headers, subscribe first into a buffer, take `await getScanSnapshot()`, write `event: snapshot`, then flush buffered `event: scan` frames. Send `: heartbeat` every 25 seconds. Unsubscribe and clear timer on `req.close`.
- `GET /pending` uses `getScanPendingCounts()` from Task 4.

- [ ] **Step 4: Run the test**

Run the Task 5 command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scanEvents.ts backend/src/routes/scan.ts backend/tests/scanEvents.test.ts backend/tests/scanRoute.test.ts
git commit -m "feat: add scan event stream"
```

---

### Task 6: Pairing hygiene, device list scope, and rate-limit hashing

**Files:**
- Modify: `backend/src/middleware/rateLimit.ts`
- Modify: `backend/src/routes/users.ts`
- Modify: `frontend/src/pages/users/DevicesPage.tsx`
- Test: `backend/tests/scanRateLimit.test.ts`, `backend/tests/devicePairingValidation.test.ts`, `frontend/tests/deviceManagementScannerCopy.test.ts`

**Interfaces:**
- Consumes: `normalizePairingCode` from Task 1.
- Produces:
  - `hashRateLimitCredential(value: string | undefined): string`
  - `normalizeStoredPairingCode(value: string | null | undefined): string | null`

- [ ] **Step 1: Write failing tests**

Assert in `backend/tests/scanRateLimit.test.ts`:

```ts
test('rate limit key hashes credential', () => {
  const plain = 'SCN-D5885F64'
  const key = hashRateLimitCredential(plain)
  assert.match(key, /^[a-f0-9]{64}$/)
  assert.ok(!key.includes(plain))
})
```

Assert in `backend/tests/devicePairingValidation.test.ts`:
- `normalizeStoredPairingCode(' scn-d5885f64 ') === 'SCN-D5885F64'`
- `normalizeStoredPairingCode('BAD-CODE') === null`
- source string: `users.ts` uses the normalizer in `saveDevice`
- source string: `scan.ts` `/devices` uses `requireRole('leader', 'admin')`

Assert in `frontend/tests/deviceManagementScannerCopy.test.ts`:
- `DevicesPage.tsx` contains a mask helper such as `maskPairingCode`
- table cell uses the mask helper
- edit form still renders the full pairing input

- [ ] **Step 2: Run the test**

Run:

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanRateLimit.test.ts tests/devicePairingValidation.test.ts
```

Then from `frontend/`:

```powershell
../backend/node_modules/.bin/tsx --test tests/deviceManagementScannerCopy.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implement**

Implement:
- `hashRateLimitCredential` with SHA-256; `scanLimiter` key uses `${req.ip}:${hashRateLimitCredential(authHeader ?? prefixPairing ?? bodyPairing)}`. Prefix extraction uses `splitScanCode(req.body?.code)`.
- `normalizeStoredPairingCode` enforces `/^SCN-[A-Z0-9]{8}$/` after trim/uppercase. Use it in `deviceSchema` transform or `saveDevice` before Prisma write. Existing nonconforming rows such as seed `SCN-DEMO001` stay readable; saving one requires an eight-character code. Generator remains `SCN-${uuid8}`.
- Mask Device Management table pairing with `SCN-••••••••1234` style or equivalent; do not modify the admin edit input.
- Keep `GET /api/scan/devices` full-code response restricted to `leader`/`admin`.

- [ ] **Step 4: Run the tests**

Run both commands from Step 2. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/middleware/rateLimit.ts backend/src/routes/users.ts frontend/src/pages/users/DevicesPage.tsx backend/tests/scanRateLimit.test.ts backend/tests/devicePairingValidation.test.ts frontend/tests/deviceManagementScannerCopy.test.ts
git commit -m "feat: harden pairing credential handling"
```

---

### Task 7: LAN bind and documentation

**Files:**
- Modify: `backend/src/config/env.ts`
- Modify: `backend/src/server.ts`
- Modify: `backend/README.md`
- Modify: `frontend/README.md`
- Test: `backend/tests/serverHost.test.ts`

**Interfaces:**
- Produces: `env.host: string`, default `127.0.0.1`.

- [ ] **Step 1: Write failing test**

Assert source strings:
- `env.ts` reads `HOST`
- `server.ts` calls `listen(env.port, env.host)`
- README contains `HOST=0.0.0.0` and `CORS_ORIGIN`
- README states no public internet exposure

- [ ] **Step 2: Run the test**

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/serverHost.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implement**

Add `host` to env with default `127.0.0.1`. Change `server.ts` to `app.listen(env.port, env.host, ...)`. Update both READMEs with LAN setup: `HOST=0.0.0.0`, explicit CORS allowlist, `VITE_API_URL=http://<IP-PC-LAN>:4000/api`, Vite `--host 0.0.0.0`, pairing-only wireless payload, simulator URL, and SSE behavior.

- [ ] **Step 4: Run the test**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/config/env.ts backend/src/server.ts backend/README.md frontend/README.md backend/tests/serverHost.test.ts
git commit -m "feat: add explicit LAN host configuration"
```

---

### Task 8: Dashboard SSE stream client

**Files:**
- Create: `frontend/src/lib/scanStream.ts`
- Test: `frontend/tests/scanStream.test.ts`

**Interfaces:**
- Consumes: `getToken`, `clearToken` from `frontend/src/lib/api.js`; snapshot/event shapes from Tasks 3-4.
- Produces:
  - `interface ScanStreamFrame { name: string; data: unknown }`
  - `parseSseChunk(chunk: string): { frames: ScanStreamFrame[]; remainder: string }`
  - `openScanStream(options: { onFrame(frame: ScanStreamFrame): void; onUnauthorized(): void; onError(error: unknown): void }): () => void`

- [ ] **Step 1: Write failing tests**

Create `frontend/tests/scanStream.test.ts`:

```ts
test('parses complete SSE frames and keeps partial remainder', () => {
  const result = parseSseChunk('event: snapshot\ndata: {"pending":{"assy":1}}\n\nevent: sc')
  assert.equal(result.frames.length, 1)
  assert.equal(result.frames[0].name, 'snapshot')
  assert.equal(result.remainder, 'event: sc')
})

test('stream sends bearer token and handles 401 without device credential', () => {
  // source-string assertions:
  // includes "Authorization: Bearer ${token}"
  // includes "clearToken()"
  // does not include "pairingCode"
  readFileSync(new URL('../src/lib/scanStream.ts', import.meta.url), 'utf8')
})
```

- [ ] **Step 2: Run the test**

From `frontend/`:

```powershell
../backend/node_modules/.bin/tsx --test tests/scanStream.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implement `openScanStream`**

Behavior:
- Fetch `${BASE_URL}/scan/events` with `Authorization: Bearer ${getToken()}` and `Accept: text/event-stream`.
- If response status is 401, call `clearToken()` then `options.onUnauthorized()`. Stop reconnect.
- Parse stream chunks with `parseSseChunk`, dispatch each frame.
- On network error or normal stream end without 401, call `options.onError(error)` and schedule the next reconnect after 1500 ms. Repeat until disposed or unauthorized. Returned disposer aborts fetch and clears timer.
- Never send pairing code or read it from localStorage.

- [ ] **Step 4: Run the test**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/scanStream.ts frontend/tests/scanStream.test.ts
git commit -m "feat: add authenticated scan stream client"
```

---

### Task 9: Dashboard state and UI update

**Files:**
- Create: `frontend/src/lib/dashboardScanState.ts`
- Create: `frontend/src/components/dashboard/ScanQueueStatus.tsx`
- Modify: `frontend/src/pages/dashboard/DashboardPage.tsx`
- Modify: `frontend/src/lib/inventoryApi.ts`
- Test: `frontend/tests/dashboardScanState.test.ts`, `frontend/tests/dashboardRealtime.test.ts`

**Interfaces:**
- Consumes: Task 8 frames; `getScanPending()` from `inventoryApi.ts`.
- Produces:
  - `DashboardScanState { pending: ScanPendingCounts | null; latest: ScanEvent | null; seenRequestCodes: string[] }`
  - `applyScanSnapshot(state, snapshot): DashboardScanState`
  - `applyScanEvent(state, event): DashboardScanState`
  - `ScanQueueStatus` component with props `{ pending, latest }`

- [ ] **Step 1: Write failing tests**

Create `frontend/tests/dashboardScanState.test.ts`:

```ts
test('snapshot replaces pending state instead of appending', () => {
  const next = applyScanSnapshot(
    { pending: { assy: 9, subAssy: 9, supplier: 9 }, latest: oldEvent, seenRequestCodes: [] },
    { pending: { assy: 1, subAssy: 2, supplier: 3 }, latest: newEvent },
  )
  assert.deepEqual(next.pending, { assy: 1, subAssy: 2, supplier: 3 })
  assert.equal(next.latest?.requestCode, newEvent.requestCode)
})

test('duplicate requestCode event is ignored', () => {
  const once = applyScanEvent(emptyState, event)
  const twice = applyScanEvent(once, event)
  assert.deepEqual(twice, once)
})

test('older event cannot replace newer latest after reconnect', () => {
  const state = applyScanEvent(emptyState, newEvent)
  const replayed = applyScanEvent(state, oldEvent)
  assert.deepEqual(replayed, state)
})
```

Create `frontend/tests/dashboardRealtime.test.ts` source assertions:
- `DashboardPage.tsx` imports `openScanStream`
- `DashboardPage.tsx` imports `getScanPending`
- `DashboardPage.tsx` renders `<ScanQueueStatus`
- `navigation.ts` does not contain scanner simulator path
- `DashboardPage.tsx` does not navigate to queue routes on scan event

- [ ] **Step 2: Run the test**

From `frontend/`:

```powershell
../backend/node_modules/.bin/tsx --test tests/dashboardScanState.test.ts tests/dashboardRealtime.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implement**

Behavior:
- `applyScanSnapshot` sets `pending` and `latest` from snapshot and resets `seenRequestCodes` to `[snapshot.latest?.requestCode]` when present.
- `applyScanEvent` returns the same state when `event.requestCode` is already seen or when `event.at <= state.latest.at`; otherwise updates `latest`, appends code, and leaves counts untouched. Dashboard calls `getScanPending()` after a new event to refresh counts.
- `DashboardPage` opens the stream on mount, closes on unmount, applies snapshot/scan frames through the reducer, and calls `getScanPending()` on each accepted scan frame.
- `ScanQueueStatus` renders three counts and one latest part line. No queue navigation is triggered.

- [ ] **Step 4: Run the test**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/dashboardScanState.ts frontend/src/components/dashboard/ScanQueueStatus.tsx frontend/src/pages/dashboard/DashboardPage.tsx frontend/src/lib/inventoryApi.ts frontend/tests/dashboardScanState.test.ts frontend/tests/dashboardRealtime.test.ts
git commit -m "feat: update dashboard from scan events"
```

---

### Task 10: Hidden scanner simulator page

**Files:**
- Create: `frontend/src/lib/scannerSimulatorApi.ts`
- Create: `frontend/src/lib/barcodeDetector.ts`
- Create: `frontend/src/pages/tools/ScannerSimulatorPage.tsx`
- Modify: `frontend/src/App.tsx`
- Test: `frontend/tests/scannerSimulator.test.ts`

**Interfaces:**
- Consumes: `createScanDedupe` from `frontend/src/lib/scanDedupe.js`; backend `/api/scan` contract from Task 2-3.
- Produces:
  - `buildSimulatorPayload(pairingCode: string, code: string): { pairingCode: string; code: string; source: 'wireless' }`
  - `postSimulatorScan(payload, apiUrl = import.meta.env.VITE_API_URL ?? '/api'): Promise<unknown>`
  - `isBarcodeDetectorSupported(): boolean`

- [ ] **Step 1: Write failing tests**

Create `frontend/tests/scannerSimulator.test.ts`:

```ts
test('simulator payload carries pairing and no JWT', () => {
  assert.deepEqual(buildSimulatorPayload(' scn-d5885f64 ', '5220BA42'), {
    pairingCode: 'scn-d5885f64',
    code: '5220BA42',
    source: 'wireless',
  })
})
```

Source assertions:
- `scannerSimulatorApi.ts` does not import `getToken`
- `scannerSimulatorApi.ts` does not set `Authorization`
- `ScannerSimulatorPage.tsx` uses `createScanDedupe` with `3000`
- `ScannerSimulatorPage.tsx` displays `destination` and `request.code`
- `App.tsx` contains `/tools/scanner-simulator` outside the `RequireAuth` wrapper
- `navigation.ts` does not contain `/tools/scanner-simulator`

- [ ] **Step 2: Run the test**

From `frontend/`:

```powershell
../backend/node_modules/.bin/tsx --test tests/scannerSimulator.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Implement**

Behavior:
- `buildSimulatorPayload` preserves the typed code as-is and pairs it with `source: 'wireless'`. Backend normalizes pairing.
- `postSimulatorScan` uses plain `fetch` to `${apiUrl}/scan` with JSON body and no Authorization header. Parse JSON response; throw on non-OK with backend message.
- `barcodeDetector.ts` checks `typeof BarcodeDetector !== 'undefined'` and exposes a small `detectQrFromStream(video)` helper using native API only. No new dependency.
- Simulator page has pairing input, code input, optional camera button, submit button, busy guard, 3000 ms dedupe via `createScanDedupe`, and result panel showing `destination`, `request.code`, and error message. It never stores pairing in localStorage.
- Add route `/tools/scanner-simulator` in `App.tsx` outside `RequireAuth`, before catch-all. Do not add nav entry.

- [ ] **Step 4: Run the test**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/scannerSimulatorApi.ts frontend/src/lib/barcodeDetector.ts frontend/src/pages/tools/ScannerSimulatorPage.tsx frontend/src/App.tsx frontend/tests/scannerSimulator.test.ts
git commit -m "feat: add hidden wireless scanner simulator"
```

---

### Task 11: HID regression and full verification

**Files:**
- No new production files expected. Modify only if a failing test exposes a regression.
- Tests: all backend and frontend tests.

**Interfaces:**
- Consumes: every earlier task.

- [ ] **Step 1: Run backend suite**

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/*.test.ts
npm run typecheck
```

Expected: all tests PASS, typecheck PASS.

- [ ] **Step 2: Run frontend suite**

From `frontend/`:

```powershell
../backend/node_modules/.bin/tsx --test tests/*.test.ts
npm run typecheck
npm run build
```

Expected: all tests PASS, typecheck PASS, build PASS.

- [ ] **Step 3: Verify HID regression**

Run:

```powershell
../backend/node_modules/.bin/tsx --test tests/scannerHid.test.ts tests/globalScanReceiver.test.ts
```

Expected: PASS with existing `fed34f8` constants and behavior unchanged.

- [ ] **Step 4: Local smoke against `127.0.0.1:4000`**

Use the real `public` schema and running backend on `127.0.0.1:4000`:
- POST `{ "pairingCode": "SCN-D5885F64", "code": "5220BA42", "source": "wireless" }` with no Authorization header. Expect 201, `destination` derived by backend, and matching `lastSeen` change.
- Repeat same payload twice inside 2000 ms. Expect one created request for supplier cases; production duplicates must return 409.
- POST invalid pairing without Authorization. Expect 403 generic message and no `lastSeen` change.
- POST with `Authorization: Bearer invalid` plus a valid pairing. Expect 401 and no device lookup.
- POST conflicting prefix/body pairing. Expect 400 conflict message.
- GET `/api/scan/pending` and confirm counts follow Task 4 rules.
- Open `/api/scan/events` with a valid user token, confirm `snapshot` frame, then POST a valid scan from a separate client and wait for the `scan` frame. Do not assert the frame arrives after the POST response; SSE publish and HTTP response order is not guaranteed. The commit-gated proof is Task 3's deferred-promise test plus the DB row existing when the frame is handled.
- Reconnect the stream once and confirm snapshot replaces state without adding a second row or duplicate `latest` entry.

- [ ] **Step 5: LAN and HP simulator acceptance**

Run backend with `HOST=0.0.0.0`, not `127.0.0.1`. Set `CORS_ORIGIN` to the explicit LAN frontend origin and start Vite with `--host 0.0.0.0`. On the HP, use `VITE_API_URL=http://<IP-PC-LAN>:4000/api` and open `http://<IP-PC-LAN>:5173/tools/scanner-simulator` over the same Wi-Fi.
- No WPC browser or account session is open on the sending computer.
- Enter an existing online pairing code and a QR code in the hidden simulator page, then submit.
- Confirm the request row exists in `public`, `Device.lastSeen` advanced, and the dashboard on another client received the SSE update without refresh.
- Confirm the simulator page shows `destination` and `request.code`.
- This is an HP browser simulator acceptance test, not a claim that a physical scanner was tested.

- [ ] **Step 6: Verify working tree**

```bash
git diff --check
git status --porcelain
```

Expected: no output from either command.

- [ ] **Step 7: Commit only if regression fixes were needed**

```bash
git add <exact files changed by failing tests>
git commit -m "fix: resolve verification regressions"
```

---

## Self-Review

- **Spec coverage:** wireless device auth, strict JWT, no fallback, pairing conflict, scan-only device rights, pairing validation/masking, rate-limit hash, audit `scannerDeviceId`/`source`, single processor, commit-gated publish, legacy emit, authoritative pending counts, SSE snapshot/reconnect/dedupe, dashboard counts/latest part, hidden simulator, LAN bind, CORS allowlist, and no new menu all map to Tasks 1-10.
- **Step scan:** each task has a failing test command, a single implementation responsibility, a green command, and a commit.
- **Type consistency:** `ScanEvent`, `ScanEventSource`, `ScanActor`, `ScanPrincipal`, `ScanProcessDeps`, `ScanPendingCounts`, and `ScanSnapshot` use the same names in backend and frontend reducer tasks.
- **Review Focus:** all seven failure modes have owning tests in Tasks 1, 2, 3, 4, 6, 8, and 9. Pairing-required and `lastSeen` coverage also live in Tasks 1-3.
- **Race fix:** SSE subscribes before snapshot, flushes buffered events, and the reducer rejects older `at` values. This prevents lost or replayed state between snapshot and subscription.
- **Verification split:** local smoke uses `127.0.0.1`; HP simulator acceptance uses `HOST=0.0.0.0`. SSE checks commit gating without assuming HTTP response/event ordering.
- **Latest coverage:** snapshot `latest` reads `productionRequest`, `materialRequest`, and Sub Assy `queueItem`, excluding `AUTO-` rows.
- **Proportion:** the plan documents decisions and interfaces; bodies are left to the implementer except exact query rules and exact protected strings required by the spec.
