# Stage 4 Implementation Plan — Kanban Allocation Engine

## Phases

### Phase 1: Types & Kanban Unit Building
- Add `KanbanUnit`, `ShiftAllocation`, `DayAllocationDetail` interfaces
- `buildKanbanUnits()`: convert part demand → full + partial kanban units
- Each unit: partNumber, sequence, pcs, durationSeconds, deadline

### Phase 2: Subset-Sum DP Shift Balancing
- `allocateKanbanToShifts()`: DP on S1 minutes, feasible if s<=capS1 && (T-s)<=capS2
- Phase cost selection per §12.3
- Tie-break per §12.6
- `KANBAN_FORCED_OVERTIME` when no normal combination feasible

### Phase 3: Overload DP Backlog Selection
- `allocateBacklogDP()`: knapsack on duration with pcs cost
- Select subset with total duration >= excess, minimum pcs
- Local search swap backlog/allocated units

### Phase 4: Load Leveling Between Days
- Sort units by deadline, duration, partNumber
- Place on least-loaded feasible day
- Local search: move heaviest→lightest, swap pairs
- `LOAD_IMBALANCE` warning if unresolved

### Phase 5: Schema & Persistence
- Add missing fields to WeeklyProductionPlanDay (normalMinutes, overtimeMinutes, etc.)
- Add missing fields to WeeklyProductionPlan (hasOverload, etc.)
- Remove @ts-ignore from persistProductionAllocation
- Migration for wpc_test_* only

### Phase 6: Golden Tests
- Normal, overtime, overload, multi-part, partial kanban
- DP shift balancing, DP overload, tie-break
- Load leveling, non-working day, inactive shift
- Master data missing, backlog per part
- Large input performance boundary

### Phase 7: Documentation
- Update STAGE-4 doc, PROGRESS, CHANGELOG, TEST-REPORT, NEXT-STEP
