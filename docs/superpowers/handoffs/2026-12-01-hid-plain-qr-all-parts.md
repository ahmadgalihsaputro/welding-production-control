# HID Plain QR → All Parts Queue Verification Handoff

## Summary
Implemented QR polos (plain JSON) scanning via HID scanners directly into production queue for all part types (Assy, Sub_Assy, Press_Part, Child_Part, Bolt, Nut) without per-scan login or prefix. All 5 tasks complete.

## Commits
| Task | Commit | Description |
|------|--------|-------------|
| 1 | `ec4e023` | HID accepts plain JSON QR; `source: 'hid'` sent to API |
| 2 | `fbf8cf8` | Backend accepts authenticated HID scans without device pairing |
| 3 | `b027a2e` | Schema extends `QueueType` enum; all production types route through collect |
| 4 | `5d93231` | Frontend maps all 6 part types in UI, API, barcode parser, dashboard, queue page |
| 5 | *(this commit)* | Verification and handoff |

## Test Results
- **Backend**: 234/234 pass (`cd backend && npm test`)
- **Frontend typecheck**: pass (`cd frontend && npm run typecheck`)
- **Frontend build**: pass (`cd frontend && npm run build`)
- **Frontend targeted**: 15/15 pass (scannerHid, scanHidApi, queueTypeMapping)

## Key Behaviors Verified
| Behavior | Test |
|----------|------|
| Fast JSON QR + Enter → single scan | `scannerHid.test.ts: fast JSON QR and Enter emits one scan` |
| Slow JSON keystrokes → no scan | `scannerHid.test.ts: slow JSON characters do not scan` |
| HID source with valid token → no pairing lookup | `scanAuth.test.ts: authenticated HID scan without pairing` |
| HID source without token → 403 | `scanAuth.test.ts: HID source without token still requires pairing` |
| Duplicate `kanbanId` → 409, no extra `QueueItem` | `scanCollect.test.ts: Press_Part duplicate kanbanId returns 409` |
| QR without `kanbanId` → 422 | `scan.test.ts: kanban payload without kanbanId is rejected` |
| QR with `preview: true` → 422 | `scan.test.ts: preview kanban is rejected by production scan` |
| All 6 part types create `QueueItem` directly | `scanCollect.test.ts: 6 per-type collect tests` |
| `ScanEvent.destination` = `part` for Press/Child/Bolt/Nut | `scanPending.test.ts` latest snapshot includes part queue items |
| Shift logic: S1→S2 same day, S2→S1 next day | `shiftResolution.test.ts` |
| Over-plan → `over_plan`; no plan → `unplanned` | `scanCollect.test.ts` |

## HID Auth Boundaries (Audit)
- **Allowed**: `Authorization: Bearer <token>` + `source: 'hid'` + `principal.kind === 'user'` + `principal.source === 'hid'` → no device lookup, `scanPrincipal.source = 'hid'`
- **Denied**: HID without token → 403; HID with non-scan role (`management`) → 403; HID with `principal.source !== 'hid'` → no bypass
- **Unaffected**: Wireless scanner pairing (`SCN-` prefix), supplier scan, manual scan

## Frontend Mapping
| UI `QueueType` | API `ApiQueueType` | Destination Label |
|----------------|-------------------|-------------------|
| `Assy` | `Assy` | `assy` |
| `Sub Assy` | `Sub_Assy` | `sub-assy` |
| `Press Part` | `Press_Part` | `part` |
| `Child Part` | `Child_Part` | `part` |
| `Bolt` | `Bolt` | `part` |
| `Nut` | `Nut` | `part` |

Dashboard `ScanQueueStatus` shows "Scan Part" card (purple). `ProductionQueuePage` uses `/production/allocation` for new types.

## Service Smoke
- Backend `http://127.0.0.1:4000/api/health`: **not running** (service not started)
- Frontend `http://127.0.0.1:5173/`: **not running** (service not started)

Start services before physical scanner verification:
```bash
# Terminal 1
cd backend && npm run dev
# Terminal 2
cd frontend && npm run dev
```

## Hardware Verification (Pending)
Physical HID scanner verification not performed. User must:
1. Start backend and frontend services
2. Log in as operator/leader/admin
3. Scan a printed kanban QR (JSON payload with `kanbanId`, `partType`, etc.)
4. Confirm:
   - Single scan event emitted (no double-scan)
   - Queue item appears in correct queue (Assy/Sub Assy/Part)
   - Dashboard "Scan Part" counter increments for Press/Child/Bolt/Nut
   - Re-scan same `kanbanId` → 409 toast, no duplicate

## Files Changed (Summary)
```
backend/prisma/schema.prisma                    # QueueType enum +6 values
backend/prisma/migrations/...extend_queue_type_all_parts/  # ALTER TYPE ADD VALUE
backend/src/lib/scan.ts                         # collect-only routing, 6 part types
backend/src/lib/scanAccess.ts                   # new part types authorized per role
backend/src/lib/scanProcess.ts                  # HID auth path, no device update
backend/src/lib/scanEvents.ts                   # destination 'part' for new types
backend/src/lib/scanPending.ts                  # pending.part count
backend/src/middleware/scanAuth.ts              # HID bypass without pairing
backend/src/routes/scan.ts                      # scanSchema source:'hid'
backend/tests/scanCollect.test.ts               # 6 per-type tests + duplicate
backend/tests/scanPending.test.ts               # part pending count
backend/tests/scanAuth.test.ts                  # HID auth tests
backend/tests/scanProcess.test.ts               # HID process tests
frontend/src/types/index.ts                     # QueueType 6 values
frontend/src/lib/productionApi.ts               # ApiQueueType, toUiType/toApiType
frontend/src/lib/kanbanBarcode.ts               # parser accepts 6 partType
frontend/src/lib/dashboardScanState.ts          # destination 'part', pending.part
frontend/src/components/dashboard/ScanQueueStatus.tsx  # Scan Part card
frontend/src/hooks/useGlobalScanReceiver.ts     # success message for 'part'
frontend/src/pages/production/ProductionQueuePage.tsx    # copy for 6 types
frontend/src/components/ui/StatCard.tsx         # 'purple' tone
frontend/src/data/productionPlanning.ts         # CycleTimeConfig type
frontend/tests/scannerHid.test.ts               # JSON QR tests
frontend/tests/scanHidApi.test.ts               # HID source API test
frontend/tests/queueTypeMapping.test.ts         # round-trip + parser tests
```

## Notes
- No `wpc_audit` schema, no trial worktree/branch, no port 4100/5273 used
- No GitHub push (local commits only)
- 12 pre-existing frontend `.js` module-not-found failures unchanged
- Minor deferred: scanner JSON whitespace trim, hook duplicate `'{"'` literal (predicate not exported)