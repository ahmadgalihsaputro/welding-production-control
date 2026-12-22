import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  buildKanbanUnits,
  KanbanUnit,
  allocateDayToShifts,
  selectBacklogDP,
  isDpInputSafe,
  loadLevelingDays,
  ActiveShiftConfig,
  DayAllocationDetail,
} from '../../src/modules/weekly-plan/kanbanAllocation.js'

const ACTIVE_BOTH: ActiveShiftConfig = { s1Active: true, s2Active: true }
const ACTIVE_S1_ONLY: ActiveShiftConfig = { s1Active: true, s2Active: false }
const ACTIVE_S2_ONLY: ActiveShiftConfig = { s1Active: false, s2Active: true }
const ACTIVE_NONE: ActiveShiftConfig = { s1Active: false, s2Active: false }

function unit(
  partNumber: string,
  sequence: number,
  pcs: number,
  cycleTimeSeconds: number,
  deadline: string | null = null,
  isPartial: boolean = false
): KanbanUnit {
  return {
    partNumber,
    sequence,
    pcs,
    durationSeconds: pcs * cycleTimeSeconds,
    durationMinutes: (pcs * cycleTimeSeconds) / 60,
    deadline,
    isPartial,
  }
}

describe('Kanban Allocation Engine — buildKanbanUnits', () => {
  test('full kanbans only: 100 pcs, k=10, cycleTime=60s → 10 units × 10 pcs × 60s', () => {
    const result = buildKanbanUnits({
      partNumber: 'PART-A',
      customerCollectQty: 100,
      qtyPerKanban: 10,
      cycleTimeSeconds: 60,
      deadline: '2026-12-14',
    })
    assert.equal(result.masterDataStatus, 'OK')
    assert.equal(result.units.length, 10)
    for (const u of result.units) {
      assert.equal(u.pcs, 10)
      assert.equal(u.durationSeconds, 600)
      assert.equal(u.durationMinutes, 10)
      assert.equal(u.isPartial, false)
    }
    assert.equal(result.masterDataIssues.length, 0)
  })

  test('full + partial: 105 pcs, k=10 → 10 full + 1 partial (5 pcs)', () => {
    const result = buildKanbanUnits({
      partNumber: 'PART-B',
      customerCollectQty: 105,
      qtyPerKanban: 10,
      cycleTimeSeconds: 60,
      deadline: null,
      allowPartial: true,
    })
    assert.equal(result.masterDataStatus, 'OK')
    assert.equal(result.units.length, 11)
    const fullUnits = result.units.filter((u) => !u.isPartial)
    const partialUnits = result.units.filter((u) => u.isPartial)
    assert.equal(fullUnits.length, 10)
    assert.equal(partialUnits.length, 1)
    assert.equal(partialUnits[0].pcs, 5)
    assert.equal(partialUnits[0].durationSeconds, 300)
    assert.equal(partialUnits[0].durationMinutes, 5)
  })

  test('exact multiple: 50 pcs, k=10 → 5 units, no partial', () => {
    const result = buildKanbanUnits({
      partNumber: 'PART-C',
      customerCollectQty: 50,
      qtyPerKanban: 10,
      cycleTimeSeconds: 120,
      deadline: '2026-12-15',
    })
    assert.equal(result.units.length, 5)
    assert.equal(result.units[0].pcs, 10)
    assert.equal(result.units[0].durationSeconds, 1200)
    assert.equal(result.units[0].durationMinutes, 20)
    assert.equal(result.units[4].sequence, 4)
  })

  test('master data missing: cycleTime null → MASTER_DATA_MISSING, no units', () => {
    const result = buildKanbanUnits({
      partNumber: 'PART-X',
      customerCollectQty: 100,
      qtyPerKanban: 10,
      cycleTimeSeconds: null,
      deadline: '2026-12-14',
    })
    assert.equal(result.masterDataStatus, 'MASTER_DATA_MISSING')
    assert.equal(result.units.length, 0)
    assert.equal(result.masterDataIssues[0], 'CYCLE_TIME_MISSING')
  })

  test('zero qty: 0 pcs → 0 units, OK status', () => {
    const result = buildKanbanUnits({
      partNumber: 'PART-Z',
      customerCollectQty: 0,
      qtyPerKanban: 10,
      cycleTimeSeconds: 60,
      deadline: null,
    })
    assert.equal(result.masterDataStatus, 'OK')
    assert.equal(result.units.length, 0)
  })
})

describe('Kanban Allocation Engine — allocateDayToShifts', () => {
  test('normal phase M=200: S1=130, S2=70, kanban units 10 min each', () => {
    // 20 units × 10 min each = 200 min total
    // targetS1 = 130, targetS2 = 70
    // DP should find S1=130 (13 units), S2=70 (7 units)
    const units: KanbanUnit[] = []
    for (let i = 0; i < 20; i++) {
      units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    }
    const result = allocateDayToShifts({
      units,
      totalMinutes: 200,
      phase: 'normal',
      activeShift: ACTIVE_BOTH,
    })
    assert.equal(result.s1Allocation?.totalMinutes, 130)
    assert.equal(result.s2Allocation?.totalMinutes, 70)
    assert.equal(result.s1Units.length, 13)
    assert.equal(result.s2Units.length, 7)
    assert.equal(result.forcedOvertime, false)
    assert.equal(result.warnings.length, 0)
  })

  test('normal phase M=600: S1=330, S2=270', () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 60; i++) {
      units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    }
    const result = allocateDayToShifts({
      units,
      totalMinutes: 600,
      phase: 'normal',
      activeShift: ACTIVE_BOTH,
    })
    assert.equal(result.s1Allocation?.totalMinutes, 330)
    assert.equal(result.s2Allocation?.totalMinutes, 270)
    assert.equal(result.s1Units.length, 33)
    assert.equal(result.s2Units.length, 27)
  })

  test('overtime phase M=1000: 10-min kanban granularity → S1=550, S2=450', () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 100; i++) {
      units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    }
    const result = allocateDayToShifts({
      units,
      totalMinutes: 1000,
      phase: 'overtime',
      activeShift: ACTIVE_BOTH,
    })
    // Target S1=555 (480+75) unreachable with 10-min units.
    // DP picks closest balanced-spares split: 550/450, tie-break minimizes overtime.
    assert.equal(result.s1Allocation?.totalMinutes, 550)
    assert.equal(result.s2Allocation?.totalMinutes, 450)
    assert.equal(result.s1Allocation?.normalMinutes, 480)
    assert.equal(result.s1Allocation?.overtimeMinutes, 70)
    assert.equal(result.s2Allocation?.normalMinutes, 420)
    assert.equal(result.s2Allocation?.overtimeMinutes, 30)
  })

  test('overload M=1300: backlog DP first, then shift split of remaining 1250', () => {
    // 130 units × 10 min = 1300 min. Excess over 1250 = 50 min → 5 units deferred.
    const units: KanbanUnit[] = []
    for (let i = 0; i < 130; i++) {
      units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    }
    const backlog = selectBacklogDP({ units, excessMinutes: 50 })
    assert.equal(backlog.backlogUnits.length, 5)
    assert.equal(backlog.backlogPcs, 50)
    assert.equal(backlog.allocatedUnits.length, 125)

    const result = allocateDayToShifts({
      units: backlog.allocatedUnits,
      totalMinutes: 1250,
      phase: 'overload',
      activeShift: ACTIVE_BOTH,
    })
    assert.equal(result.s1Allocation?.totalMinutes, 680)
    assert.equal(result.s2Allocation?.totalMinutes, 570)
  })

  test('S1 only active: M=700 → all to S1, OVERLOAD warning 20 min over 680', () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 70; i++) {
      units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    }
    const result = allocateDayToShifts({
      units,
      totalMinutes: 700,
      phase: 'normal',
      activeShift: ACTIVE_S1_ONLY,
    })
    assert.equal(result.s1Allocation?.totalMinutes, 700)
    assert.equal(result.s2Allocation, null)
    assert.equal(result.s2Units.length, 0)
    assert.equal(
      result.warnings.some((w) => w.includes('OVERLOAD') && w.includes('20')),
      true
    )
    assert.equal(result.forcedOvertime, true)
  })

  test('S2 only active: M=500 → all to S2, overload=0 (under 570)', () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 50; i++) {
      units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    }
    const result = allocateDayToShifts({
      units,
      totalMinutes: 500,
      phase: 'normal',
      activeShift: ACTIVE_S2_ONLY,
    })
    assert.equal(result.s1Allocation, null)
    assert.equal(result.s2Allocation?.totalMinutes, 500)
    assert.equal(result.s1Units.length, 0)
  })

  test('no active shift: error returned', () => {
    const units: KanbanUnit[] = [unit('PART-A', 0, 10, 60)]
    const result = allocateDayToShifts({
      units,
      totalMinutes: 10,
      phase: 'normal',
      activeShift: ACTIVE_NONE,
    })
    assert.equal(result.s1Allocation, null)
    assert.equal(result.s2Allocation, null)
    assert.equal(result.warnings.some((w) => w.includes('NO_ACTIVE_SHIFT')), true)
  })

  test('KANBAN_FORCED_OVERTIME: combination forces overtime even M<=900', () => {
    // S1=500, S2=300 with 10-min units: no exact normal split possible
    // But DP should still find something. Use a case where no feasible combo exists.
    // 1 unit of 500 min + 1 unit of 300 min = 800 min total
    // capS1=480, capS2=420: 500 > 480, 300 > 420 is false but 500 > 480
    // So S1 can't take 500-min unit in normal phase
    const units: KanbanUnit[] = [
      unit('PART-BIG', 0, 500, 1, '2026-12-14'), // 500 min
      unit('PART-SMALL', 0, 300, 1, '2026-12-14'), // 300 min
    ]
    const result = allocateDayToShifts({
      units,
      totalMinutes: 800,
      phase: 'normal',
      activeShift: ACTIVE_BOTH,
    })
    // DP should find S1=300, S2=500 (but S2 cap 420 in normal, so infeasible)
    // Or S1=500 > 480 infeasible. No feasible combo → forced overtime
    assert.equal(result.forcedOvertime, true)
    assert.equal(result.warnings.some((w) => w.includes('KANBAN_FORCED_OVERTIME')), true)
  })
})

describe('Kanban Allocation Engine — selectBacklogDP', () => {
  test('overload 50 min: F(10min/10pcs) + G(40min/20pcs) → backlog 50min/30pcs', () => {
    // Per Stage 1 §12.4 example: excess=50 min
    // Options: 5×F=50min/50pcs, 2×G=80min/40pcs, F+G=50min/30pcs
    // Minimum pcs = F+G = 30 pcs
    const units: KanbanUnit[] = [
      unit('F', 0, 10, 60, null), // 10 min, 10 pcs
      unit('F', 1, 10, 60, null), // 10 min, 10 pcs
      unit('F', 2, 10, 60, null), // 10 min, 10 pcs
      unit('F', 3, 10, 60, null), // 10 min, 10 pcs
      unit('F', 4, 10, 60, null), // 10 min, 10 pcs
      unit('G', 0, 20, 120, null), // 40 min, 20 pcs
      unit('G', 1, 20, 120, null), // 40 min, 20 pcs
    ]
    const result = selectBacklogDP({ units, excessMinutes: 50 })
    assert.equal(result.backlogSeconds, 3000) // 50 min
    assert.equal(result.backlogPcs, 30) // 10 + 20 = 30 pcs
    assert.equal(result.backlogUnits.length, 2) // 1 F + 1 G
    // Verify one F and one G in backlog
    const fCount = result.backlogUnits.filter((u) => u.partNumber === 'F').length
    const gCount = result.backlogUnits.filter((u) => u.partNumber === 'G').length
    assert.equal(fCount, 1)
    assert.equal(gCount, 1)
  })

  test('no excess: excess=0 → no backlog', () => {
    const units: KanbanUnit[] = [unit('A', 0, 10, 60)]
    const result = selectBacklogDP({ units, excessMinutes: 0 })
    assert.equal(result.backlogUnits.length, 0)
    assert.equal(result.allocatedUnits.length, 1)
    assert.equal(result.backlogPcs, 0)
  })

  test('excess exceeds total: all units to backlog', () => {
    const units: KanbanUnit[] = [unit('A', 0, 10, 60)] // 10 min
    const result = selectBacklogDP({ units, excessMinutes: 60 }) // 60 min > 10 min
    assert.equal(result.backlogUnits.length, 1)
    assert.equal(result.allocatedUnits.length, 0)
    assert.equal(result.backlogPcs, 10)
  })
})

describe('Kanban Allocation Engine — isDpInputSafe', () => {
  test('small input: safe', () => {
    const units: KanbanUnit[] = [unit('A', 0, 10, 60)]
    assert.equal(isDpInputSafe(units), true)
  })

  test('too many units: unsafe', () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 201; i++) {
      units.push(unit('A', i, 10, 60))
    }
    assert.equal(isDpInputSafe(units), false)
  })

  test('too many seconds: unsafe', () => {
    const units: KanbanUnit[] = [unit('A', 0, 10, 20000)] // 200000 seconds > 100000
    assert.equal(isDpInputSafe(units), false)
  })
})

describe('Kanban Allocation Engine — loadLevelingDays', () => {
  test('holiday dengan working override menjadi tujuan leveling yang feasible', () => {
    const unitsByDate = new Map([
      ['2026-12-14', [0, 1, 2].map((i) => unit('A', i, 10, 60, '2026-12-15'))],
      ['2026-12-15', []],
    ])
    const { dayAllocations } = loadLevelingDays({
      unitsByDate,
      workdays: [1, 2, 3, 4, 5],
      holidays: ['2026-12-15'],
      workingOverrides: ['2026-12-15'],
    })
    assert.equal(dayAllocations.get('2026-12-15')?.units.length, 1)
  })

  test('single day: no change', () => {
    const unitsByDate = new Map<string, KanbanUnit[]>()
    unitsByDate.set('2026-12-14', [unit('A', 0, 10, 60, '2026-12-14')])
    const result = loadLevelingDays({
      unitsByDate,
      workdays: [1, 2, 3, 4, 5, 6],
      holidays: [],
    })
    assert.equal(result.dayAllocations.size, 1)
    assert.equal(result.dayAllocations.get('2026-12-14')?.totalMinutes, 10)
    assert.equal(result.warnings.length, 0)
  })

  test('two days imbalanced: units move to lighter day until balanced', () => {
    // Day 1: 600 min, Day 2: 100 min → difference 500 > largest unit (10 min)
    // Deadlines allow moving to 2026-12-15
    const unitsByDate = new Map<string, KanbanUnit[]>()
    const day1Units: KanbanUnit[] = []
    for (let i = 0; i < 60; i++) day1Units.push(unit('A', i, 10, 60, '2026-12-15'))
    const day2Units: KanbanUnit[] = []
    for (let i = 0; i < 10; i++) day2Units.push(unit('B', i, 10, 60, '2026-12-15'))
    unitsByDate.set('2026-12-14', day1Units)
    unitsByDate.set('2026-12-15', day2Units)

    const result = loadLevelingDays({
      unitsByDate,
      workdays: [1, 2, 3, 4, 5, 6],
      holidays: [],
    })
    assert.equal(result.dayAllocations.size, 2)
    const d1 = result.dayAllocations.get('2026-12-14')!.totalMinutes
    const d2 = result.dayAllocations.get('2026-12-15')!.totalMinutes
    assert.equal(d1 + d2, 700) // Total preserved
    assert.ok(Math.abs(d1 - d2) <= 10, 'Load should be balanced within one kanban unit')
  })

  test('deadline blocks move: LOAD_IMBALANCE warning kept', () => {
    // Day 1 units have deadline 2026-12-14: cannot move to 2026-12-15
    const unitsByDate = new Map<string, KanbanUnit[]>()
    const day1Units: KanbanUnit[] = []
    for (let i = 0; i < 60; i++) day1Units.push(unit('A', i, 10, 60, '2026-12-14'))
    const day2Units: KanbanUnit[] = []
    for (let i = 0; i < 10; i++) day2Units.push(unit('B', i, 10, 60, '2026-12-15'))
    unitsByDate.set('2026-12-14', day1Units)
    unitsByDate.set('2026-12-15', day2Units)

    const result = loadLevelingDays({
      unitsByDate,
      workdays: [1, 2, 3, 4, 5, 6],
      holidays: [],
    })
    const d1 = result.dayAllocations.get('2026-12-14')!.totalMinutes
    const d2 = result.dayAllocations.get('2026-12-15')!.totalMinutes
    assert.equal(d1, 600)
    assert.equal(d2, 100)
    assert.equal(
      result.warnings.some((w) => w.includes('LOAD_IMBALANCE')),
      true
    )
  })

  test('holiday: not a working day', () => {
    const unitsByDate = new Map<string, KanbanUnit[]>()
    unitsByDate.set('2026-12-18', [unit('A', 0, 10, 60, '2026-12-18')]) // Holiday
    const result = loadLevelingDays({
      unitsByDate,
      workdays: [1, 2, 3, 4, 5, 6],
      holidays: ['2026-12-18'],
    })
    // The unit is still assigned to the date in unitsByDate, but load leveling
    // doesn't remove it from holidays. The calendar check is done elsewhere.
    // This test verifies the function doesn't crash on holiday dates.
    assert.equal(result.dayAllocations.size, 1)
  })
})

describe('Kanban Allocation Engine — integration: multi-part per day', () => {
  test('two parts same day: combined minutes, per-part shift breakdown', () => {
    // Part A: 200 min (20 units × 10 min), Part B: 100 min (10 units × 10 min)
    // Total: 300 min → targetS1=180, targetS2=120
    const units: KanbanUnit[] = []
    for (let i = 0; i < 20; i++) units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    for (let i = 0; i < 10; i++) units.push(unit('PART-B', i, 10, 60, '2026-12-14'))

    const result = allocateDayToShifts({
      units,
      totalMinutes: 300,
      phase: 'normal',
      activeShift: ACTIVE_BOTH,
    })
    assert.equal(result.s1Allocation?.totalMinutes, 180)
    assert.equal(result.s2Allocation?.totalMinutes, 120)
    assert.equal(result.s1Units.length, 18)
    assert.equal(result.s2Units.length, 12)
  })

  test('partial kanban stays whole on one shift', () => {
    // Part with partial kanban: 105 pcs, k=10 → 10 full (100 min) + 1 partial (5 min)
    // Plus another part: 95 min → total 200 min
    // The partial (5 min) must not be split across shifts
    const units: KanbanUnit[] = []
    for (let i = 0; i < 10; i++) units.push(unit('PART-A', i, 10, 60, '2026-12-14'))
    units.push(unit('PART-A', 10, 5, 60, '2026-12-14', true)) // partial: 5 min
    for (let i = 0; i < 9; i++) units.push(unit('PART-B', i, 10, 60, '2026-12-14'))
    units.push(unit('PART-B', 9, 5, 60, '2026-12-14', true)) // partial: 5 min
    // Total: 100 + 5 + 90 + 5 = 200 min

    const result = allocateDayToShifts({
      units,
      totalMinutes: 200,
      phase: 'normal',
      activeShift: ACTIVE_BOTH,
    })
    // Verify no partial is split: each partial unit is entirely in S1 or S2
    const partialInS1 = result.s1Units.filter((u) => u.isPartial)
    const partialInS2 = result.s2Units.filter((u) => u.isPartial)
    const allPartials = [...partialInS1, ...partialInS2]
    assert.equal(allPartials.length, 2) // Both partials placed somewhere
    // Total minutes should match
    assert.equal(result.s1Allocation!.totalMinutes + result.s2Allocation!.totalMinutes, 200)
  })
})
