/**
 * Stage 4 persistence mapping unit tests.
 *
 * Tests the PURE mapping helpers of productionPlanning.service:
 * - buildDayAllocationUpdate (S1/S2 minutes, spares, backlogPcs, targetShift)
 * - resolveCapMinutes (single-shift overload regression)
 * No DB access.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDayAllocationUpdate,
  dailyAllocationCapacitySummary,
  resolveCapMinutes,
  SHIFT_CAPACITY_S1,
  SHIFT_CAPACITY_S2,
  type DailyAllocation,
} from '../../src/modules/weekly-plan/productionPlanning.service.js'
import { computePlanAllocations } from '../../src/modules/weekly-plan/productionPlanningCore.js'
import type { KanbanUnit } from '../../src/modules/weekly-plan/kanbanAllocation.js'

function mkUnit(partNumber: string, pcs: number, seconds: number): KanbanUnit {
  return {
    partNumber,
    sequence: 0,
    pcs,
    durationSeconds: seconds,
    durationMinutes: seconds / 60,
    deadline: null,
    isPartial: false,
  }
}

function mkShift(shift: 1 | 2, minutes: number, normal: number, overtime: number) {
  const capacity = shift === 1 ? SHIFT_CAPACITY_S1 : SHIFT_CAPACITY_S2
  return {
    shift,
    units: [],
    totalSeconds: minutes * 60,
    totalMinutes: minutes,
    normalMinutes: normal,
    overtimeMinutes: overtime,
    normalSpareMinutes: Math.max(0, capacity.NORMAL - normal),
    overtimeSpareMinutes: Math.max(0, capacity.OVERTIME - overtime),
    totalSpareMinutes: Math.max(0, capacity.MAX - minutes),
  }
}

function mkAlloc(overrides: Partial<DailyAllocation> = {}): DailyAllocation {
  return {
    collectDate: '2026-12-14',
    productionDate: '2026-12-14',
    totalMinutes: 1000,
    overloadMinutes: 0,
    allocationStatus: 'OK',
    warnings: [],
    masterDataIssues: [],
    s1Units: [],
    s2Units: [],
    backlogUnits: [],
    s1Allocation: mkShift(1, 550, 480, 70),
    s2Allocation: mkShift(2, 450, 420, 30),
    partShiftAllocations: [],
    lines: [
      {
        lineId: 'line-1',
        partNumber: 'PART-A',
        plannedQtyPcs: 1000,
        totalMinutes: 1000,
        cycleTimeSeconds: 60,
        masterDataStatus: 'OK',
        s1Pcs: 550,
        s2Pcs: 450,
        backlogPcs: 0,
      },
    ],
    ...overrides,
  }
}

describe('buildDayAllocationUpdate', () => {
  test('dual shift: stores S1 and S2 minutes + spares, targetShift null', () => {
    const data = buildDayAllocationUpdate(mkAlloc(), mkAlloc().lines[0])
    assert.equal(data.targetShift, null)
    assert.equal(data.s1NormalMinutes, 480)
    assert.equal(data.s1OvertimeMinutes, 70)
    assert.equal(data.s1NormalSpareMinutes, 0)
    assert.equal(data.s1OvertimeSpareMinutes, 130)
    assert.equal(data.s1TotalSpareMinutes, 130)
    assert.equal(data.s2NormalMinutes, 420)
    assert.equal(data.s2OvertimeMinutes, 30)
    assert.equal(data.s2NormalSpareMinutes, 0)
    assert.equal(data.s2OvertimeSpareMinutes, 120)
    assert.equal(data.s2TotalSpareMinutes, 120)
    assert.equal(data.overloadMinutes, 0)
  })

  test('backlogPcs per part stored from line entry', () => {
    const alloc = mkAlloc({
      lines: [
        { lineId: 'line-1', partNumber: 'PART-A', plannedQtyPcs: 950, totalMinutes: 950, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 500, s2Pcs: 400, backlogPcs: 50 },
      ],
    })
    const data = buildDayAllocationUpdate(alloc, alloc.lines[0])
    assert.equal(data.backlogPcs, 50)
    assert.equal(data.plannedQtyPcs, 950)
  })

  test('S1 only: targetShift 1, s2 fields null, spares per §13', () => {
    const alloc = mkAlloc({
      s1Allocation: mkShift(1, 700, 480, 220),
      s2Allocation: null,
      overloadMinutes: 20,
    })
    const data = buildDayAllocationUpdate(alloc, alloc.lines[0])
    assert.equal(data.targetShift, 1)
    assert.equal(data.s1NormalMinutes, 480)
    assert.equal(data.s1OvertimeMinutes, 220)
    assert.equal(data.s1OvertimeSpareMinutes, 0)
    assert.equal(data.s1TotalSpareMinutes, 0)
    assert.equal(data.s2NormalMinutes, null)
    assert.equal(data.s2TotalSpareMinutes, null)
    assert.equal(data.overloadMinutes, 20)
  })

  test('S2 only: targetShift 2, s1 fields null', () => {
    const alloc = mkAlloc({
      s1Allocation: null,
      s2Allocation: mkShift(2, 500, 420, 80),
    })
    const data = buildDayAllocationUpdate(alloc, alloc.lines[0])
    assert.equal(data.targetShift, 2)
    assert.equal(data.s1NormalMinutes, null)
    assert.equal(data.s2NormalMinutes, 420)
    assert.equal(data.s2OvertimeMinutes, 80)
    assert.equal(data.s2OvertimeSpareMinutes, 70)
    assert.equal(data.s2TotalSpareMinutes, 70)
  })

  test('multiple part numbers and production dates map independently', () => {
    const alloc = mkAlloc({
      collectDate: '2026-12-15',
      productionDate: '2026-12-16',
      lines: [
        { lineId: 'line-1', partNumber: 'PART-A', plannedQtyPcs: 500, totalMinutes: 500, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 300, s2Pcs: 200, backlogPcs: 0 },
        { lineId: 'line-2', partNumber: 'PART-B', plannedQtyPcs: 500, totalMinutes: 500, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 250, s2Pcs: 250, backlogPcs: 10 },
      ],
    })
    const d1 = buildDayAllocationUpdate(alloc, alloc.lines[0])
    const d2 = buildDayAllocationUpdate(alloc, alloc.lines[1])
    assert.equal(d1.backlogPcs, 0)
    assert.equal(d2.backlogPcs, 10)
    assert.equal(
      (d1.productionDate as Date).toISOString(),
      (d2.productionDate as Date).toISOString()
    )
  })
})

describe('dailyAllocationCapacitySummary', () => {
  test('unused active shift spare is reported without changing the populated target shift', () => {
    const alloc = computePlanAllocations([{
      id: 'spare-line', partNumber: 'SPARE', customerCollectQty: 40,
      qtyPerKanban: 40, cycleTimeSeconds: 60,
      days: [{ id: 'spare-day', lineId: 'spare-line', collectDate: '2026-12-14', customerCollectQty: 40 }],
    }]).dailyAllocations[0]
    assert.deepEqual(dailyAllocationCapacitySummary(alloc), {
      targetShift: 1, normalMinutes: 40, overtimeMinutes: 0,
      normalSpareMinutes: 860, overtimeSpareMinutes: 350, totalSpareMinutes: 1210,
    })
    assert.equal(buildDayAllocationUpdate(alloc, alloc.lines[0]).targetShift, 1)
  })
  test('dual shift reports combined minutes and spare capacity without a target shift', () => {
    assert.deepEqual(dailyAllocationCapacitySummary(mkAlloc()), {
      targetShift: null,
      normalMinutes: 900,
      overtimeMinutes: 100,
      normalSpareMinutes: 0,
      overtimeSpareMinutes: 250,
      totalSpareMinutes: 250,
    })
  })

  test('single shift keeps its target; no shift reports zero capacity', () => {
    assert.equal(dailyAllocationCapacitySummary(mkAlloc({ s2Allocation: null })).targetShift, 1)
    assert.equal(dailyAllocationCapacitySummary(mkAlloc({
      s1Allocation: null,
    })).targetShift, 2)
    assert.equal(dailyAllocationCapacitySummary(mkAlloc({
      s1Allocation: null,
      s2Allocation: null,
    })).targetShift, null)
    assert.equal(dailyAllocationCapacitySummary(mkAlloc({
      s1Allocation: null,
      s2Allocation: null,
    })).totalSpareMinutes, 0)
  })
})

describe('resolveCapMinutes (single-shift overload regression)', () => {
  test('dual shift cap = 1250', () => {
    assert.equal(resolveCapMinutes({ s1Active: true, s2Active: true }), 1250)
  })
  test('S1-only cap = 680 (not 1250)', () => {
    assert.equal(resolveCapMinutes({ s1Active: true, s2Active: false }), SHIFT_CAPACITY_S1.MAX)
  })
  test('S2-only cap = 570 (not 1250)', () => {
    assert.equal(resolveCapMinutes({ s1Active: false, s2Active: true }), SHIFT_CAPACITY_S2.MAX)
  })
})
