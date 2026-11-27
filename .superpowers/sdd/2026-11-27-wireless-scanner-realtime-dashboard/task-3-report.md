# Task 3 Report: Single scan processor with commit-gated publish

## What I implemented

- Created `backend/src/lib/scanEvents.ts`: shared `scanEventBus` (EventEmitter subclass, maxListeners 1000), `subscribe(listener)`, `publish(event)`, `publishScanEvent(event)`. Task 5 will extend this file only.
- Created `backend/src/lib/scanProcess.ts`: `processScanRequest(input, deps?)` producing `ScanOutcome`. Order: `splitScanCode` -> `selectPairingCode` (400 conflict / 403 missing pairing) -> `updateLastSeen(principal.scannerDeviceId, new Date(input.now))` when device id exists, before QR resolution -> `resolveCode` -> `authorize` -> production branch (`createProduction` -> `audit` with suffix -> `publish`) -> supplier branch (idempotency key validation -> derive/scope key -> `findSupplierByKey` replay -> `createSupplier` -> audit -> publish).
- `ProcessScanInput` now requires `deviceName: string`; route passes `req.scanDeviceName ?? req.scanPrincipal!.name`; `ScanOutcome.device` set from `input.deviceName`. No `device: principal.name` restored.
- `backend/src/lib/scan.ts`: `ScanActor` extended with `id`, `kind`, optional `scannerDeviceId`, optional `source`; audit detail suffix appended to production and supplier `auditLog.create` details: ` | actorKind=<kind>; source=<source>` plus `; scannerDeviceId=<id>` when present. No new column.
- `backend/src/routes/scan.ts`: `POST /` now `scanLimiter -> authenticateScan -> processScanRequest`; response `res.status(outcome.status).json({ destination, device: outcome.device, request })`.
- `backend/src/routes/production.ts`: legacy scan passes full actor (id, name, kind user, source manual) to `createProductionScanRequest`, then `publishScanEvent` with destination, partNumber, requestCode, source 'manual', current timestamp after committed work.

## TDD evidence

### RED

Focused command (from `backend/`):

```powershell
$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'
npx --no-install tsx --test tests/scanProcess.test.ts
```

Failing output: `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '...\backend\src\lib\scanProcess.js'` imported from `tests/scanProcess.test.ts`. Expected fail: processor missing.

### GREEN

Same focused command after implementation:

```text
✔ publishes production event only after create resolves (6.9151ms)
✔ duplicate production does not publish (0.7551ms)
✔ supplier replay does not publish (0.3173ms)
✔ audit detail carries device id and derived source (0.2527ms)
✔ JWT scan with a valid prefix also updates scanner lastSeen (0.27ms)
ℹ tests 5
ℹ pass 5
ℹ fail 0
```

## Full suite and typecheck

- Full suite (from `backend/`, `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'`):

```powershell
npx --no-install tsx --test tests/*.test.ts
```

Result: `ℹ tests 140`, `ℹ pass 140`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 0`.

- Typecheck (`npm run typecheck` from `backend/`): `tsc --noEmit -p tsconfig.json` exited 0, no output.

## Files changed

- `backend/src/lib/scanEvents.ts` (new)
- `backend/src/lib/scanProcess.ts` (new)
- `backend/src/lib/scan.ts` (modified)
- `backend/src/routes/scan.ts` (modified)
- `backend/src/routes/production.ts` (modified)
- `backend/tests/scanProcess.test.ts` (new)
- `backend/tests/scanRoute.test.ts` (modified, stale source assertions updated for processor-owned flow)
- `backend/tests/qrPartNumberScan.test.ts` (modified, stale route-source assertions updated)

## Self-review findings

- Publish gated last: production path awaits create -> audit -> publish; duplicate short-circuits before audit/publish.
- Supplier replay returns 201 ok without audit or publish; create failure returns error outcome without publish.
- `lastSeen` updated whenever `scannerDeviceId` exists, before QR resolution; JWT + valid prefix covered by test.
- Audit suffix format: ` | actorKind=<kind>; source=<source>` + `; scannerDeviceId=<id>` only when present.
- Legacy scan validation untouched; publish added after committed create.

## Concerns, if any

- Real-runtime audit: helper-level `auditLog.create` (inside create transaction, now suffix-appended) plus processor default `deps.audit` write -> possible double audit write per scan. Task brief requires both behaviors; flagged for controller review.
- `resolveCode` dep return type extended with optional `error` to preserve existing 409 kanban-not-ready behavior.

## Report file

`C:\Users\HP ENVY\Downloads\BUILD\welding-production-control\.superpowers\sdd\2026-11-27-wireless-scanner-realtime-dashboard\task-3-report.md`

## Fix round 0 (concern)

Resolved the double-audit concern above: `createProductionScanRequest` and `createSupplierQueueRequest` already write the suffixed `auditLog` row inside their own transactions. The default `deps.audit` now performs no write, while an injected `deps.audit` still runs normally.

### RED

Regression test `default audit does not write because scan helpers already write the audit row` patches `prisma.auditLog.create`, calls `defaultScanProcessDeps.audit(...)`, and asserts zero writes. With the previous default deps, that call executed `prisma.auditLog.create({ data: { title: detail, detail, type: 'scan', line: null } })`, so the patched counter was 1 and the assertion failed (`expected 0, actual 1`). The failure came from the prior subagent's test design; it was not re-run after the fix landed.

### GREEN

Focused command (from `backend/`, `$env:DATABASE_URL='postgresql://postgres:123456@localhost:5432/wpc?schema=public'`):

```powershell
npx --no-install tsx --test tests/scanProcess.test.ts
```

Result:

```text
✔ publishes production event only after create resolves
✔ duplicate production does not publish
✔ supplier replay does not publish
✔ audit detail carries device id and derived source
✔ JWT scan with a valid prefix also updates scanner lastSeen
✔ default audit does not write because scan helpers already write the audit row
ℹ tests 6
ℹ pass 6
ℹ fail 0
```

### Full suite and typecheck

- Full suite (from `backend/`, same `DATABASE_URL`): `npx --no-install tsx --test tests/*.test.ts` -> `ℹ tests 141`, `ℹ pass 141`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 0`.
- Typecheck (from `backend/`): `npm run typecheck` (`tsc --noEmit -p tsconfig.json`) exited 0 with no diagnostics.

### Files changed

- `backend/src/lib/scanProcess.ts`: exported `defaultScanProcessDeps`; default `audit` is now a no-op with a one-line why comment. Injected `deps.audit` unchanged.
- `backend/tests/scanProcess.test.ts`: static imports for `prisma` and `defaultScanProcessDeps`; added the zero-write regression test with patch/restore in `try/finally`.
- `.superpowers/sdd/2026-11-27-wireless-scanner-realtime-dashboard/task-3-report.md`: this section.

### Concerns, if any

- No remaining duplicate-audit concern for default deps: each successful production or supplier scan now produces exactly one audit row, written by the helper transaction.
- The regression test patches the Prisma delegate directly rather than injecting deps; it restores the original in `finally`, but a future concurrent test touching `auditLog.create` in the same process could interfere.
- `defaultScanProcessDeps.audit` now ignores its arguments; if a future scan path is added without a helper-level audit write, the default path will silently write nothing. Keep helper-level audit writes mandatory for new scan branches.

## Fix round 1

Fixed the task review findings. TDD order: failing tests first, then implementation.

### RED

Focused command (from `backend/`):

```powershell
npx --no-install tsx --test tests/scanProcess.test.ts tests/qrPartNumberScan.test.ts
```

New tests failed before the fix:

- `production scan creates from the resolved kanban payload, not the raw input`: `actual: '5220BA42'`, `expected: 'KANBAN-JSON'`. `processScanRequest` passed `split.code` to `createProduction`.
- `supplier race replay does not audit or publish`: `actual: 1`, `expected: 0` audit calls. The unique-violation replay path was treated as a fresh create.
- `scan processor uses the resolved code and resolves before authorization`: source assertion `actual: false`. `scanProcess.ts` still contained `deps.createProduction(split.code, actor)`.
- `supplier helper marks both existing-row replay paths`: source assertion `actual: false`. `scan.ts` had no `replayed: true` marks.

### GREEN

Same focused command after the fix: `ℹ tests 17`, `ℹ pass 17`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 0`.

### Full suite and typecheck

- Full suite (from `backend/`): `npx --no-install tsx --test tests/*.test.ts` -> `ℹ tests 145`, `ℹ pass 145`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 0`.
- Typecheck (from `backend/`): `npm run typecheck` (`tsc --noEmit -p tsconfig.json`) exited 0, no diagnostics.

### Files changed

- `backend/src/lib/scanProcess.ts`: production branch now calls `deps.createProduction(resolved.code, actor)`, so plain part-number QR scans use the resolved canonical Kanban JSON. `ScanProcessDeps.createSupplier` success value type extended with `replayed?: boolean`; a replayed result returns 201 without audit or publish.
- `backend/src/lib/scan.ts`: `createSupplierQueueRequest` success value type extended with `replayed?: boolean`; both existing-row returns (pre-check and unique violation) set `replayed: true`.
- `backend/tests/scanProcess.test.ts`: added the resolved-code production test and the supplier race replay test.
- `backend/tests/qrPartNumberScan.test.ts`: restored source coverage for `deps.createProduction(resolved.code, actor)`, resolve-before-authorize order, and two `replayed: true` marks in `scan.ts`.

### Report corrections

- The earlier self-review claim "Supplier replay returns 201 ok without audit or publish" was only true for the processor pre-check (`findSupplierByKey`). The helper unique-violation replay path returned an existing row that the processor treated as fresh, so it could audit and publish twice. Fixed in this round.
- The earlier report did not state which code the production branch forwarded to `createProduction`. It forwarded `split.code`, so plain part-number QR resolution replaced the payload in `resolved.code` but the canonical Kanban JSON was discarded. Fixed in this round.

### Concerns, if any

- None blocking. `findSupplierByKey` pre-check and helper replay both skip audit and publish now; the helper row is already audited by the original create transaction.

