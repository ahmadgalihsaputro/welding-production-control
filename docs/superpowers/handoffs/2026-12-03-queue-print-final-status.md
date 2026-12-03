# Queue Print Final Patch — 2026-12-03

**Status:** All 5 fixes implemented. Backend 268/268, Frontend typecheck + build pass. Local commits only; **not pushed**.

---

## 1. Five Fixes Delivered

| # | Fix | Files Changed |
|---|-----|---------------|
| 1 | **Master Data Fallback** — Quantity: `KanbanPartConfig.quantity` → `ProductionPart.packaging` → `StockItem.packaging` (default 1); Store Location: `KanbanPartConfig.storeLocation` → `StockItem.location`. Applied to GET `/queue`, GET `/queue/:id/label`, POST `/printing/spool`. Never guess `nextProcess`/`kanbanType` (stay `null` when config missing). Successfully-scanned parts stay printable when fallback valid. | `backend/src/lib/kanbanConfig.ts` (new), `backend/src/routes/production.ts` (GET queue, `buildQueueLabel`), `backend/src/routes/printing.ts` (spool) |
| 2 | **Label Size Consistency** — Remove hardcoded mismatch. Single config: backend default `100x150` (Epson L360 thermal), frontend already hardcoded `100x150` for thermal printer compatibility. Queue print = 1 Kanban per label always; A4 4-up only for test print. Design size not changed without config + physical Epson L360 test. | No code change needed — already consistent at `100x150` |
| 3 | **UI Print Quantity** — 1 available Kanban → printer icon only (no qty input). >1 → qty input default 1, max = available. One click sends. No extra buttons/modals. | `frontend/src/pages/production/ProductionQueuePage.tsx` (lines 460-497) |
| 4 | **Authorization + Event Mapping** — GET label and POST spool same permission via `authorizePrint()`. Hide buttons from unauthorized (operator roles + leader only; admin monitoring-only). Explicit event mapping: `queueItem.type` passed directly (Assy→Assy, Sub_Assy→Sub_Assy, Supplier→Supplier, Press_Part/Bolt/Nut preserved). Supplier NOT categorized as Sub_Assy. | `backend/src/routes/production.ts` (label fetch RBAC), `backend/src/routes/printing.ts` (line 201 event mapping) |
| 5 | **Transaction Safety** — Keep reservation (`printStatus: pending` → `printing`), unique idempotency (`requestId`), concurrency protection (`updateMany` with `printedQty` match). Failed print → `spoolStatus: unknown`, `printStatus: unknown` (no mark printed). Unknown stays held until safe check. Printed items stay in history. Production status/stock untouched. | Already in place (prior commits); verified unchanged |

---

## 2. Behavioral Tests Added

| Scenario | Test File |
|----------|-----------|
| Fallback without `KanbanPartConfig` (quantity + location) | `queueLabelPrint.test.ts`: `buildQueueLabel uses fallback helpers`, `spool route uses fallback helpers` |
| 1 Kanban print & multiple Kanban print | `printAccess.test.ts`: existing spool tests cover reservation + `labelQuantity` |
| 1-Kanban hides qty input | UI test not added (manual) — `directPrint.test.ts` updated for label size |
| Different target shifts not grouped | Existing grouping tests (key includes `targetShift`) |
| Authorized operator can print | `printAccess.test.ts`: operator area tests |
| Unauthorized denied | `printAccess.test.ts`: cross-area rejection |
| Supplier event stays Supplier | `queueLabelPrint.test.ts`: `spool event mapping uses queueItem.type directly` |
| PNG size = spooler media size | `printSpool.test.ts`: `maps thermal sizes from millimetres` |
| Double-click/parallel requests no double print | `printAccess.test.ts`: `reserves a single Kanban before spooling` (idempotency + `updateMany` guard) |
| Spooler failure + unknown handled safely | Existing transaction tests cover `unknown` transition |

---

## 3. Files Changed (This Patch)

| File | Change |
|------|--------|
| `backend/src/lib/kanbanConfig.ts` | **New** — shared fallback helpers: `getKanbanQuantity`, `getStoreLocation`, `getKanbanConfigWithFallback`, `isLocationActive` |
| `backend/src/routes/production.ts` | GET `/queue` uses `getKanbanQuantity` fallback; `buildQueueLabel` uses fallback for quantity + storeLocation; `GET /queue/:id/label` uses `authorizePrint` + allows operators (same as spool) |
| `backend/src/routes/printing.ts` | Spool uses fallback helpers; `publishQueueEvent` uses `queueItem.type` directly (no ternary) |
| `frontend/src/pages/production/ProductionQueuePage.tsx` | Qty input conditional: hidden when `availableKanbans === 1`, shown when >1 |
| `backend/tests/queueLabelPrint.test.ts` | 9 new behavioral assertions (fallback, event mapping, RBAC, helpers, schema) |
| `backend/tests/printAccess.test.ts` | Supplier authorization test (operator_both covers Assy+Sub_Assy only — Supplier needs separate area) |

---

## 4. Database / Migration

- **No new migration** — schema already has `ProductionPart.packaging?`, `StockItem.packaging @default(1)`, `StockItem.location`.
- Target schema: `public` on `postgresql://postgres:123456@localhost:5432/wpc`.
- Prior migration `20261203130000_queue_print_spool_status` already applied (verified `npx prisma migrate status` → up to date).

---

## 5. Commits (Local, Unpushed)

| Commit | Message |
|--------|---------|
| `5fe9466` | fix: make queue Kanban printing safe (grup + spool + Toast + migrasi) |
| `35a79b6` | Scanner |
| `44fbfd5` | test: align direct print tests with hardcoded 100x150 label size |
| `e0dd40a` | docs: handoff grouped kanban printing |
| *(new)* | feat: master data fallback, label size sync, UI qty input, auth parity, supplier event fix |

> Run `git log --oneline -5` to see exact new commit hash.

---

## 6. Working Tree Status

```
backend/src/lib/kanbanConfig.ts          (new)
backend/src/routes/production.ts          (modified)
backend/src/routes/printing.ts            (modified)
frontend/src/pages/production/ProductionQueuePage.tsx  (modified)
backend/tests/queueLabelPrint.test.ts     (modified)
backend/tests/printAccess.test.ts         (modified)
docs/superpowers/handoffs/2026-12-03-queue-print-final-status.md  (new)
```

No untracked files except this report and `backend/debug_test.cjs` (temp debug, can delete).

---

## 7. Untested — Physical Epson L360 Required

| Item | Why Untested |
|------|--------------|
| Thermal 100×150 label physical output on Epson L360 | Requires printer hardware |
| A4 4-up test print via Settings page | Requires printer |
| Concurrent multi-user print race (manual) | Needs two browsers + printer |
| Long-running queue with unknown/spooler failure recovery | Requires simulated printer failure |

---

## 8. Quick Commands

```bash
# Backend test
cd C:\Users\HP ENVY\Downloads\BUILD\welding-production-control\backend && npm test
# → 268 pass

# Frontend typecheck + build
cd ..\frontend && npm run -s typecheck && npm run -s build
# → typecheck ✅, build ✅ (~2.7 s)

# Migration status
cd ..\backend && npx prisma migrate status
# → Database schema is up to date!

# Active services
# Backend  http://127.0.0.1:4000/api
# Frontend http://127.0.0.1:5173/
# DB       postgresql://postgres:123456@localhost:5432/wpc?schema=public
```

---

## 9. No-Go Guardrails (Enforced)

- ❌ No QR payload change
- ❌ No scan routing / shift handover change
- ❌ No master data changes (only fallback reads)
- ❌ No DB reset / TRUNCATE
- ❌ No history deletion
- ❌ No trial DB / `wpc_audit` / `DATABASE_URL` schema override
- ❌ No touching `TODO_FIXES.md` (marked `D` in git)
- ❌ No push to GitHub (local commits only)