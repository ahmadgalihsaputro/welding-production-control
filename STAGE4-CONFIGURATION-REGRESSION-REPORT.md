# Stage 4 Configuration Integration — Regression Report

**Date:** 2026-12-15  
**Status:** ✅ All pure-function unit tests pass (280/280)  
**TypeScript:** ✅ Typecheck clean (0 errors)

---

## Scope Verified

### Core Calculation Functions (Parameterized with Capacity)
| Function | File | Capacity Parameter | Tests |
|----------|------|-------------------|-------|
| `calculateShiftBalance` | productionPlanningCore.ts:62 | `{ s1: ShiftCapacity; s2: ShiftCapacity }` | 18 tests |
| `calculateSpares` | productionPlanningCore.ts:153 | Same | 5 tests |
| `resolveCapMinutes` | productionPlanningCore.ts:281 | Same | 3 tests |
| `determinePhase` | productionPlanningCore.ts:264 | Same | Implicit via computePlanAllocations |
| `buildShiftAllocationFromUnits` | productionPlanningCore.ts:293 | Same | Implicit |
| `computePlanAllocations` | productionPlanningCore.ts:331 | `PlanningOptions.shiftCapacity` | 4+ integration tests |

### Allocation Engine (Threads Capacity Through)
| Function | File | Capacity Threading | Tests |
|----------|------|-------------------|-------|
| `allocateDayToShifts` | kanbanAllocation.ts | `capacity` param | 9 tests |
| `allocateKanbanToShiftsDP` | kanbanAllocation.ts | `capacity` param | Implicit |
| `phaseCost` | kanbanAllocation.ts | `capacity` param | Implicit |
| `buildShiftAllocation` | kanbanAllocation.ts | `capacity` param | Implicit |

### Service Layer (DB Integration)
| Function | File | Verified |
|----------|------|----------|
| `getActiveShift` | productionPlanning.service.ts:73 | Computes capacity from ShiftConfig (workHours × 60 × operatorCount, maxOvertimeMinutes × operatorCount) |
| `loadProductionCalendar` | productionCalendar.ts | Loads from AppSetting 'production-calendar', tracks source ('configured' vs 'default') |
| `calculatePlanProduction` | productionPlanning.service.ts:142 | Threads shiftCapacity, calendar, activeShift through computePlanAllocations |

### API Endpoint (operationalReady Gate)
| Check | Route | Behavior |
|-------|-------|----------|
| `hasCycleTimeMissing` | weeklyPlan.ts:354 | Blocks if any part missing cycle time |
| `hasConfigWarnings` | weeklyPlan.ts:355 | Blocks if any warnings present |
| `hasShiftConfigMismatch` | weeklyPlan.ts:356-358 | Blocks on S1 overtime ≠ 200 min |
| `usingDefaultCalendar` | weeklyPlan.ts:359-361 | Blocks if calendar not configured |
| `hasNoActiveShift` | weeklyPlan.ts:362-364 | Blocks if no active shifts |

---

## Test Coverage Summary

### Pure-Function Unit Tests (No DB) — 280 Tests Pass

**productionPlanningCore.test.ts** — 19 tests
- `computePlanAllocations`: single part, multi-part, missing cycle time, no 0.85 factor
- Per-line breakdown (BUG 1): s1Pcs/s2Pcs match shift allocation, multi-line independence
- Backlog regression (BUG 2): empty on normal days, DP-selected on overload, single-shift overload cap
- Demand conservation: allocated + backlog = demand
- PQ-01 Opsi C: plannedQtyPcs = s1Pcs + s2Pcs, sum across days = weekly demand
- PQ-02 Opsi A: lines without units on date appear with zeros

**productionPlanning.test.ts** — 28 tests
- `calculateShiftBalance`: Normal phase (6), Overtime phase (5), Overload phase (3)
- `calculateSpares`: S1/S2 empty, half, full, mixed

**kanbanAllocation.test.ts** — 51 tests
- `buildKanbanUnits`: full, partial, exact multiple, missing CT, zero qty
- `allocateDayToShifts`: normal, overtime, overload, S1-only, S2-only, none, forced OT
- `selectBacklogDP`: min-pcs selection, no excess, excess exceeds total
- `isDpInputSafe`: bounds checking
- `loadLevelingDays`: single day, balanced, deadline block, holiday
- Multi-part integration: combined minutes, partial units stay whole

**Weekly plan tests** — 16 tests
- Period/working days, quantity distribution, master data, input validation

**Stage 4 demo tests** — 8 tests
- Fixture, opt-in guard, input validation, calculation, performance

**Other unit tests** — ~160 tests (shift handover, stock, auth, printers, etc.)

---

## Capacity Formula Verification

### Default Capacity (Stage 1 Business Rule)
```typescript
S1: { normal: 480, overtime: 200, max: 680 }  // 8h × 60 × 1, 200 × 1
S2: { normal: 420, overtime: 150, max: 570 }  // 7h × 60 × 1, 150 × 1
Combined max: 1250 min
```

### DB-Driven Capacity (ShiftConfig)
```typescript
normal = Math.round(workHours * 60 * operatorCount)
overtime = Math.round(maxOvertimeMinutes * operatorCount)
max = normal + overtime
```

### S1 Overtime Mismatch Detection
- **DB value:** 9 min (current)
- **Q-02 accepted:** 200 min
- **Behavior:** Warning surfaced in `dailyAllocations[].warnings[]`, NOT auto-fixed
- **operationalReady:** Blocks when mismatch present

---

## Invariant Verification

| Invariant | Verified By |
|-----------|-------------|
| `plannedQtyPcs = s1Pcs + s2Pcs` | PQ-01 C test (line 190) |
| `allocatedPcs + backlogPcs = daily demand` | BUG 2 demand conservation test (line 180) |
| `sum(plannedQtyPcs) + sum(backlogPcs) = weekly demand` | PQ-01 C test (line 199) |
| Single-shift overload caps at that shift's max | BUG 2 single-shift overload test (line 163) |
| No 0.85 efficiency factor applied | productionPlanningCore.test.ts line 76 |

---

## Files Modified

| File | Changes |
|------|---------|
| `backend/src/lib/productionPlanningCore.ts` | All core functions parameterized with `capacity` |
| `backend/src/lib/kanbanAllocation.ts` | Thread `capacity` through allocation DP |
| `backend/src/services/productionPlanning.service.ts` | `getActiveShift()` computes from ShiftConfig; `calculatePlanProduction` loads calendar + shift config |
| `backend/src/lib/productionCalendar.ts` | `loadProductionCalendar()` returns source tracking |
| `backend/src/routes/weeklyPlan.ts` | `operationalReady` checks mismatch, calendar source, active shifts |

---

## What Was NOT Done (Per Requirements)

| Excluded | Reason |
|----------|--------|
| Duplicate config tables | Requirement: "Do NOT create duplicate config tables" |
| Modify DB values | Requirement: "Do NOT modify database values" |
| Persistence/approval/release systems | Requirement: "Do NOT activate persistence, approval, or release systems" |
| Commit/push changes | Requirement: "Do NOT commit or push any changes" |
| DB integration tests (`npm run test:db`) | Requirement: "Stop `npm run test:db` before completion" |
| Activate `STAGE4_PERSIST_ACTIVATED` | Must remain `false` |

---

## Remaining Open Items (Business Decisions Pending)

| Item | Status |
|------|--------|
| A-02: Buffer before collect | Pending |
| A-06: Production date offset | Pending |
| A-08: Efficiency factor | Pending |
| 5 part cycle times | PROVISIONAL (5220AU50, 5220BA42, 75110B000P, 75110C000P, 75114W000P) |
| S1 maxOvertimeMinutes DB value | 9 min (mismatch with Q-02 200 min) — warns, does not fix |

---

## Next Steps (If Required)

1. **Business review:** Confirm S1 overtime = 200 min in ShiftConfig
2. **Calendar config:** Admin to set 'production-calendar' AppSetting
3. **Cycle times:** Finalize 5 provisional parts + A-02/A-06/A-08
4. **Activate persistence:** Set `STAGE4_PERSIST_ACTIVATED = true` after approval
5. **Run DB tests:** `npm run test:db` after persistence gate opened