# Scanner Agent Technical Design & Staged Plan

## 1. Purpose

A single shared backend service that **all** scanner clients (future Android companion, future browser HID, future dedicated hardware) call for:

- Device validation (is this device registered & active?)
- Part lookup (normalize → master data)
- Routing (Assy / Sub Assy / Supplier queue)
- Shift target calculation (handover with calendar)
- Queue item creation / replay (idempotent)
- Scan event emission (for SSE live queue)
- All behind one HTTP endpoint so the frontend, the companion, and any future device speak the same contract.

## 2. Current State (What Exists)

| Component | Location | Status |
|-----------|----------|--------|
| Scan intake (HID + QR) | `backend/src/routes/scan.ts` → `scan.ts` lib | Working, commit `ea5e489` |
| Concurrency control | `scan.ts` advisory lock + unique `idempotencyKey` | Working |
| Master data routing | `scan.ts` `createCollectScan` → `resolveCollectTargetShift` | Working |
| Shift handover + calendar | `collectShift.ts` + `productionCalendar.ts` | Working, gated by `shift-handover` flag |
| Queue event bus + SSE | `scanEvents.ts` + `/api/scan/events` | Working, commit `34c4fc1` |
| Device registry | `Device` model + `/api/users/devices` | Working, `kind: 'scanner' | 'printer' | 'tablet'` |

**Gap:** All of the above is coupled to the **web scan route** (`POST /api/scan`). A standalone scanner (Android app, Zebra, etc.) cannot reuse it without also sending a browser-like payload and handling SSE.

## 3. Target Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      Scanner Agent Service                      │
│  (single internal module, exported for HTTP + future gRPC)      │
├─────────────────────────────────────────────────────────────────┤
│  scanAgent.processScan(input: ScanAgentInput)                   │
│    ├─ validateDevice(deviceId, actor)                           │
│    ├─ decodePayload(code) → PartNumber | KanbanBarcode         │
│    ├─ lookupMasterData(partNumber) → type, line, process, model │
│    ├─ resolveShiftTarget(actor, now, calendar)                  │
│    ├─ createOrReplayQueueItem(...)                              │
│    ├─ recordScanEvent(...)                                      │
│    └─ publishQueueEvent(...)                                    │
└─────────────────────────────────────────────────────────────────┘
         ▲                    ▲                    ▲
         │                    │                    │
    POST /api/scan      POST /api/agent/scan   Future: gRPC / MQTT
   (browser HID)       (companion/app)        (dedicated hardware)
```

**One implementation, three entry points.** The web route and the future `/api/agent/scan` both delegate to `scanAgent.processScan`.

## 4. Contracts

### 4.1 ScanAgentInput

```ts
interface ScanAgentInput {
  /** Raw string from the scanner: plain Part Number or JSON kanban barcode. */
  code: string
  /** The authenticated principal. For web: user. For companion: device + optional user. */
  actor: ScanActor
  /** Client-generated, unique per physical scan. Replay uses this key. */
  idempotencyKey: string
  /** Optional: force a specific shift (used by tests, or when operator pre-selects). */
  forceShift?: 1 | 2
  /** Optional: client timestamp (ISO). Server uses its own clock for shift math. */
  clientTimestamp?: string
}
```

### 4.2 ScanAgentOutput

```ts
interface ScanAgentOutput {
  ok: true
  queueItem: {
    id: string
    kanban: string
    partNumber: string
    type: 'Assy' | 'Sub_Assy' | 'Press_Part' | 'Child_Part' | 'Bolt' | 'Nut'
    line: string | null
    process: string | null
    model: string | null
    targetShift: 1 | 2
    targetDate: string // YYYY-MM-DD (production day)
    qtyPerKanban: number
    sourceShift: 1 | 2
    scanDate: string   // YYYY-MM-DD (production day of scan)
  }
  /** Only when a new QueueItem was created (not replay). */
  created: boolean
}
```

### 4.3 Error Shape

```ts
{ ok: false; status: 400 | 403 | 409 | 422; message: string; code?: string }
```

| status | meaning |
|--------|---------|
| 400 | Bad payload, unknown part, qty missing, shift config invalid |
| 403 | Device not registered / inactive / wrong kind |
| 409 | Shift handover on but operator has no assigned shift |
| 422 | Legacy kanban, preview kanban, ambiguous model |

## 5. Implementation Steps

### Stage A — Extract `scanAgent` Module (1–2 days)

1. Create `backend/src/lib/scanAgent.ts` with `processScan(input)` that contains the **exact** logic currently in `scan.ts` → `createCollectScan` + `createProductionScanRequest` + shift resolution + queue creation + event publish.
2. Keep `scan.ts` route as a thin wrapper: validate session → build `ScanActor` → call `scanAgent.processScan` → return HTTP response.
3. Add unit tests that call `scanAgent.processScan` directly (no HTTP).
4. **No behavior change.** All existing tests must pass.

### Stage B — Agent HTTP Endpoint (0.5 day)

1. Add `POST /api/agent/scan` in a new route file `backend/src/routes/agentScan.ts`.
2. Auth: `Authorization: Bearer <device-token>` where token is a long-lived secret stored on `Device.tokenHash` (bcrypt). Device must have `kind = 'scanner'` and `active = true`.
3. Body = `ScanAgentInput` (without `actor`; server derives it from the token).
4. Return `ScanAgentOutput` or error.
5. Rate limit: 10 req/s per device (token bucket in Redis or in-memory map).

### Stage C — Android Companion App (separate repo, 2–3 weeks)

| Feature | Notes |
|---------|-------|
| Camera scan (QR / DataMatrix) | ML Kit or ZXing |
| Bluetooth HID fallback | For legacy Code To PC compatibility |
| Device registration flow | Scan a pairing QR from Device Management → writes `Device.tokenHash` |
| Offline queue | SQLite + background sync when online |
| Shift display | Show current shift & target shift before scan |
| Config | Server URL, device ID, token (provisioned once) |

**Out of scope for WPC backend:** The companion app lives in its own repo. Backend only provides the `/api/agent/scan` contract and device provisioning API.

### Stage D — Dedicated Hardware (Zebra, Honeywell, etc.) (later)

- Same `/api/agent/scan` contract.
- Device provisioning via USB/ADB or staged QR.
- Optional: gRPC stub generated from the same TypeScript types (via `ts-proto`).

## 6. Device Provisioning (Shared)

```
Admin opens Device Management > Scanner > "Add Scanner"
   │
   ├─ Generates a random 32-byte secret
   ├─ Stores bcrypt(secret) in Device.tokenHash
   ├─ Shows a QR:  { "wpc": "device-provision", "deviceId": "dev_abc", "secret": "base64..." }
   │
   └─ Companion app scans QR → stores secret locally → uses as Bearer token
```

No password in the QR. Secret is shown once. Lost secret → revoke & re-provision.

## 7. Idempotency & Replay (Unchanged)

- Client generates `idempotencyKey = crypto.randomUUID()` per **physical scan**.
- Server: `kanbanScanEvent.idempotencyKey` unique index.
- Replay path: find existing event → return its `queueItem` (no new queue item, no new event).
- Advisory lock (`pg_advisory_xact_lock(hashtext(idempotencyKey))`) prevents concurrent duplicate creation.

## 8. Shift Handover Integration

- `scanAgent.processScan` calls `resolveCollectTargetShift(now, shifts, { sourceShift: assignedShift, calendar })`.
- `assignedShift` comes from the **actor** (user row for web, device-linked operator for companion).
- If handover flag off → falls back to server clock window (current behavior).
- If handover flag on + no assigned shift → **409** (scan rejected, operator must be assigned first).

## 9. Queue Event Emission

- `scanAgent` calls `publishQueueEvent({ type: 'queue', queueItem, sourceShift, targetShift, targetDate, scanDate })` **after** DB commit.
- SSE `/api/scan/events` and future WebSocket/gRPC streams consume the same bus.
- Leader queue pages already subscribe (commit `34c4fc1`).

## 10. Testing Strategy

| Layer | Tool | Coverage |
|-------|------|----------|
| Unit `scanAgent` | `node:test` | All routing, shift, calendar, idempotency, error paths |
| Integration `/api/scan` | existing route tests | Unchanged |
| Integration `/api/agent/scan` | new route tests | Device auth, token revocation, rate limit |
| Contract | shared TypeScript types | `ScanAgentInput` / `ScanAgentOutput` in `shared/types` (future) |

## 11. Migration & Compatibility

- **Zero breaking changes** to existing web scan flow.
- Old `QueueItem` rows stay readable & completable.
- `shift-handover` flag defaults **off** → current behavior preserved.
- Device table unchanged; only `tokenHash` column added (additive migration).
- Companion app can be built & shipped independently.

## 12. Open Questions

1. **Token storage**: `bcrypt` in `Device.tokenHash` vs. separate `DeviceToken` table? Start with column on `Device`.
2. **Rate limit storage**: In-memory map (single backend instance) vs. Redis (multi-instance)? Start in-memory; swap when scaling.
3. **Device ↔ Operator link**: For companion, does the device know the operator, or does the operator log in on the phone? Option B (operator login on phone) is cleaner — `actor.kind = 'user'` with `scannerDeviceId` set. Device token only proves the hardware is registered.
4. **Offline-first sync**: Companion queues scans locally. On sync, it calls `/api/agent/scan` per queued item. Server replay handles duplicates via `idempotencyKey`. No extra server logic needed.

## 13. File Map (New / Changed)

| File | Change |
|------|--------|
| `backend/src/lib/scanAgent.ts` | **New** — core logic |
| `backend/src/routes/scan.ts` | Thin wrapper → `scanAgent.processScan` |
| `backend/src/routes/agentScan.ts` | **New** — device-token auth endpoint |
| `backend/prisma/migrations/..._device_token_hash/` | Additive — `tokenHash` on `Device` |
| `backend/tests/scanAgent.test.ts` | **New** — unit tests for agent |
| `backend/tests/agentScanRoute.test.ts` | **New** — route tests |
| `shared/types/scanAgent.ts` | **Future** — shared contract (when companion repo exists) |

## 14. Acceptance Criteria (per Stage)

| Stage | Criteria |
|-------|----------|
| A | All existing backend tests pass; new `scanAgent.test.ts` covers 100% of logic branches |
| B | `POST /api/agent/scan` returns 200 for valid device token, 401 for invalid/revoked, 429 over rate limit; creates same `QueueItem` + events as web scan |
| C | Companion app (separate) scans a printed Part Number QR → QueueItem appears in Leader queue in < 2 s |
| D | Dedicated hardware POSTs to same endpoint → works |

## 15. Timeline Estimate

| Stage | Effort | Calendar |
|-------|--------|----------|
| A | 1–2 days | Week 1 |
| B | 0.5 day | Week 1 |
| C | 2–3 weeks | Weeks 2–4 (parallel, separate repo) |
| D | TBD | Later |

**Backend work (A+B) fits in 2–3 focused days.** Companion app is a separate project.

## 16. Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| Companion app delays block hardware integration | Agent endpoint is ready first; hardware can use it immediately |
| Token leakage | Short-lived access tokens + refresh? Start with long-lived secret; rotate on revoke. |
| Clock drift between phone & server | Server **always** uses its own `now` for shift math; `clientTimestamp` is only for diagnostics |
| Duplicate scans from offline sync | `idempotencyKey` replay handles it; no server change |

## 17. Non-Goals (Explicit)

- Browser LAN device discovery (mDNS, WebUSB, Web Bluetooth) — **not** in scope.
- Second print path — Windows Spooler remains the only path.
- Kanban barcode format change — stays Part Number only via `normalize(PartNumber)`.
- Replacing SSE with WebSocket — SSE works; keep it.

## 18. Next Action

Start **Stage A**: create `backend/src/lib/scanAgent.ts` by extracting the scan pipeline from `scan.ts`, add `scanAgent.test.ts`, verify all 259 backend tests still pass.