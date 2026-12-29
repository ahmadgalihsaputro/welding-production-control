import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  computePlanAllocations,
  type PlanningLineInput,
} from '../../src/modules/weekly-plan/productionPlanningCore.js'
import { distributeDays } from '../../src/modules/weekly-plan/weeklyPlan.js'

function line(
  id: string,
  partNumber: string,
  qty: number,
  qtyPerKanban: number,
  cycleTimeSeconds: number | null,
  collectDate = '2026-12-14'
): PlanningLineInput {
  return {
    id,
    partNumber,
    customerCollectQty: qty,
    qtyPerKanban,
    cycleTimeSeconds,
    days: [{ id: `${id}-day`, lineId: id, collectDate, customerCollectQty: qty }],
  }
}

describe('Production Planning Core — computePlanAllocations', () => {
  test('another order consumes capacity only on its own production date and shift', () => {
    const result = computePlanAllocations([
      line('first', 'PART-A', 40, 10, 60),
      line('next', 'PART-A', 40, 10, 60, '2026-12-15'),
    ], {
      shiftCapacity: {
        s1: { normal: 25, overtime: 5, max: 30 },
        s2: { normal: 25, overtime: 5, max: 30 },
      },
      reservedSecondsByDate: new Map([['2026-12-14', { s1: 900, s2: 0 }]]),
    })

    const [first, next] = result.dailyAllocations
    assert.deepEqual([first.lines[0].s1Pcs, first.lines[0].s2Pcs, first.lines[0].backlogPcs], [10, 20, 10])
    assert.equal(first.s1Allocation?.normalSpareMinutes, 0)
    assert.equal(first.s1Allocation?.totalSpareMinutes, 5)
    assert.equal(first.allocationStatus, 'OVERLOAD')
    assert.deepEqual([next.lines[1].s1Pcs, next.lines[1].s2Pcs, next.lines[1].backlogPcs], [20, 20, 0])
  })

  test('single part: 100 pcs at 60s balances PCS across shifts (A-06 production=collect, A-08 CT direct)', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 100, 10, 60)])

    assert.equal(result.dailyAllocations.length, 1)
    const day = result.dailyAllocations[0]
    assert.equal(day.collectDate, '2026-12-14')
    assert.equal(day.productionDate, '2026-12-14') // A-06: no offset
    assert.equal(day.totalMinutes, 100)
    assert.equal(day.allocationStatus, 'OK')
    assert.equal(day.s1Units.reduce((s, u) => s + u.pcs, 0), 50)
    assert.equal(day.s2Units.reduce((s, u) => s + u.pcs, 0), 50)
    assert.equal(
      day.partShiftAllocations
        .filter((p) => p.partNumber === 'PART-A')
        .reduce((s, p) => s + p.totalPcs, 0),
      100
    )
    assert.equal(day.lines[0].cycleTimeSeconds, 60)
    assert.equal(day.lines[0].masterDataStatus, 'OK')
    assert.equal(result.weeklySummary.totalMinutes, 100)
  })

  test('two parts on one date aggregate into the same day minutes', () => {
    const result = computePlanAllocations([
      line('l1', 'PART-A', 10, 10, 60),
      line('l2', 'PART-B', 20, 10, 30),
    ])

    assert.equal(result.dailyAllocations.length, 1)
    assert.equal(result.dailyAllocations[0].totalMinutes, 20)
    assert.equal(result.dailyAllocations[0].lines.length, 2)
    assert.equal(result.weeklySummary.totalMinutes, 20)
  })

  test('cycle times stay mapped to their Part Numbers in calculation output', () => {
    const result = computePlanAllocations([
      line('ba42', '5220BA42', 234, 1, 62),
      line('au50', '5220AU50', 100, 1, 57),
      line('75110b', '75110B000P', 163, 1, 68),
    ])
    const calculated = result.dailyAllocations[0].lines
    const byPart = new Map(calculated.map((entry) => [entry.partNumber, entry]))

    assert.equal(byPart.get('5220BA42')?.cycleTimeSeconds, 62)
    assert.equal(byPart.get('5220BA42')?.totalMinutes, 241.8)
    assert.equal(byPart.get('5220AU50')?.cycleTimeSeconds, 57)
    assert.equal(byPart.get('5220AU50')?.totalMinutes, 95)
    assert.equal(byPart.get('75110B000P')?.cycleTimeSeconds, 68)
    assert.equal(byPart.get('75110B000P')?.totalMinutes, 163 * 68 / 60)
  })

  test('null cycle time: no units, MASTER_DATA_MISSING, issue recorded', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 10, 10, null)])

    const day = result.dailyAllocations[0]
    assert.equal(day.allocationStatus, 'MASTER_DATA_MISSING')
    assert.deepEqual(day.masterDataIssues, ['CYCLE_TIME_MISSING:PART-A'])
    assert.equal(day.totalMinutes, 0)
    assert.equal(day.s1Units.length + day.s2Units.length, 0)
    assert.equal(day.lines[0].masterDataStatus, 'MASTER_DATA_MISSING')
    assert.equal(result.weeklySummary.daysWithMasterDataMissing, 1)
  })

test('never invents a cycle time and never applies a 0.85 factor', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 10, 10, 60)])
    assert.equal(result.dailyAllocations[0].lines[0].cycleTimeSeconds, 60)
    assert.equal(result.dailyAllocations[0].totalMinutes, 10)
  })
})

describe('weekly shift and box rules', () => {
  test('mixed packaging 39/25/30 rounds each PN 8:7 target to whole boxes', () => {
    const result = computePlanAllocations([
      line('pn39', 'A-39', 39, 39, 60),
      line('pn25', 'B-25', 50, 25, 60),
      line('pn30', 'C-30', 30, 30, 60),
    ]).dailyAllocations[0]
    const s1 = result.s1Units.reduce((sum, unit) => sum + unit.pcs, 0)
    const s2 = result.s2Units.reduce((sum, unit) => sum + unit.pcs, 0)
    assert.equal(s1, 94)
    assert.equal(s2, 25)
    assert.equal(s1 + s2, 119)
    assert.equal(result.lines.reduce((sum, row) => sum + row.backlogPcs, 0), 0)
    for (const unit of [...result.s1Units, ...result.s2Units]) {
      assert.equal(unit.pcs, { 'A-39': 39, 'B-25': 25, 'C-30': 30 }[unit.partNumber])
      assert.equal(unit.isPartial, false)
    }
  })
  test('five working days retain saved Qty Collect dates across the 8:7 shift split', () => {
    const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
    const days = distributeDays(117, dates, 39)
    const part: PlanningLineInput = {
      id: 'fixture-39', partNumber: 'FIXTURE-39', customerCollectQty: 117,
      qtyPerKanban: 39, cycleTimeSeconds: 60,
      days: days.map((day, index) => ({
        id: `fixture-${index}`, lineId: 'fixture-39',
        collectDate: day.collectDate, customerCollectQty: day.customerCollectQty,
      })),
    }
    const result = computePlanAllocations([part])
    assert.deepEqual(result.dailyAllocations.map((day) => day.lines[0].plannedQtyPcs), [39, 39, 39, 0, 0])
    assert.equal(result.weeklySummary.totalBacklogPcs, 0)
    const shiftPcs = result.dailyAllocations.reduce((sum, day) => {
      sum[0] += day.lines[0].s1Pcs
      sum[1] += day.lines[0].s2Pcs
      return sum
    }, [0, 0])
    assert.deepEqual(shiftPcs, [117, 0])
  })
  test('multiple PNs keep independent Qty Collect targets per date', () => {
    const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
    const fixtures = [['A-39', 117, 39], ['B-25', 75, 25]] as const
    const result = computePlanAllocations(fixtures.map(([pn, total, box]): PlanningLineInput => ({
      id: pn,
      partNumber: pn,
      customerCollectQty: total,
      qtyPerKanban: box,
      cycleTimeSeconds: 60,
      days: distributeDays(total, dates, box).map((day, index) => ({
        id: `${pn}-${index}`,
        lineId: pn,
        collectDate: day.collectDate,
        customerCollectQty: day.customerCollectQty,
      })),
    })))
    assert.equal(result.dailyAllocations.length, 5)
    const totals = new Map<string, number>()
    for (const [dayIndex, day] of result.dailyAllocations.entries()) {
      assert.equal(day.lines.length, 2)
      for (const row of day.lines) {
        totals.set(row.partNumber, (totals.get(row.partNumber) ?? 0) + row.plannedQtyPcs)
        assert.equal(row.s1Pcs + row.s2Pcs + row.backlogPcs, row.plannedQtyPcs)
        const expected = dayIndex < 3 ? (row.partNumber === 'A-39' ? 39 : 25) : 0
        assert.equal(row.s1Pcs, expected, `${row.partNumber} on ${day.collectDate}`)
        assert.equal(row.s2Pcs, 0, `${row.partNumber} on ${day.collectDate}`)
      }
    }
    assert.deepEqual([...totals.entries()], [['A-39', 117], ['B-25', 75]])
    assert.equal(result.weeklySummary.totalBacklogPcs, 0)
  })
  test('idle active S2 retains full spare capacity when 40 minutes fit in S1', () => {
    const day = computePlanAllocations([line('spare', 'SPARE', 40, 40, 60)]).dailyAllocations[0]
    assert.equal(day.s1Units.length, 1)
    assert.equal(day.s2Units.length, 0)
    assert.equal(day.s1Allocation?.normalSpareMinutes, 440)
    assert.equal(day.s2Allocation?.normalSpareMinutes, 420)
    assert.equal((day.s1Allocation?.normalSpareMinutes ?? 0) + (day.s2Allocation?.normalSpareMinutes ?? 0), 860)
    assert.equal((day.s1Allocation?.totalSpareMinutes ?? 0) + (day.s2Allocation?.totalSpareMinutes ?? 0), 1210)
  })
  test('172 pcs with 78-pc boxes rounds 8:7, tops up Shift 1, and keeps capacity excess in backlog', () => {
    const result = computePlanAllocations([line('exact', 'EXACT', 172, 78, 60)], {
      shiftCapacity: {
        s1: { normal: 78, overtime: 0, max: 78 },
        s2: { normal: 78, overtime: 0, max: 78 },
      },
    })
    const day = result.dailyAllocations[0]
    const calculated = day.lines[0]

    assert.equal(calculated.s1Pcs, 78)
    assert.equal(calculated.s2Pcs, 78)
    assert.equal(calculated.backlogPcs, 78)
    assert.equal(calculated.plannedQtyPcs, calculated.s1Pcs + calculated.s2Pcs)
    assert.equal(calculated.plannedQtyPcs + calculated.backlogPcs, 234)
    assert.equal(result.weeklySummary.totalBacklogPcs, 78)
    assert.equal(day.backlogUnits.length, 1)
  })

  test('full boxes are default; partial option never splits rounded box targets', () => {
    const input = line('box', 'BOX-PART', 15, 10, 60)
    for (const allowPartialBoxes of [false, true]) {
      const day = computePlanAllocations([input], { allowPartialBoxes }).dailyAllocations[0]
      assert.equal(day.lines[0].s1Pcs, 10)
      assert.equal(day.lines[0].s2Pcs, 10)
      assert.equal(day.lines[0].plannedQtyPcs, 20)
      assert.equal(day.lines[0].backlogPcs, 0)
      assert.equal(day.lines[0].partialKanbanCount, 0)
    }
  })

  test('balances weekly PCS across shifts without splitting Kanban or moving demand dates', () => {
    const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']
    const input: PlanningLineInput = {
      ...line('balanced', 'BALANCED', 80, 10, 60),
      days: dates.map((collectDate, index) => ({
        id: `balanced-${index}`,
        lineId: 'balanced',
        collectDate,
        customerCollectQty: 20,
      })),
    }
    const result = computePlanAllocations([input])
    const s1 = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].s1Pcs, 0)
    const s2 = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].s2Pcs, 0)

    assert.equal(s1 + s2, 80)
    assert.ok(Math.abs(s1 - s2) <= 10)
    assert.deepEqual(result.dailyAllocations.map((day) => day.collectDate), dates)
    for (const day of result.dailyAllocations) {
      assert.equal(day.productionDate, day.collectDate)
      assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs, 20)
      assert.ok(day.s1Units.every((unit) => unit.partNumber === 'BALANCED' && unit.pcs === 10))
      assert.ok(day.s2Units.every((unit) => unit.partNumber === 'BALANCED' && unit.pcs === 10))
    }
    assert.equal(result.weeklySummary.totalBacklogPcs, 0)
  })

  test('shift limits leave infeasible full boxes in backlog', () => {
    const result = computePlanAllocations([line('limited', 'LIMITED', 40, 10, 60)], {
      shiftCapacity: {
        s1: { normal: 10, overtime: 0, max: 10 },
        s2: { normal: 10, overtime: 0, max: 10 },
      },
    })
    const day = result.dailyAllocations[0]
    assert.equal(day.lines[0].s1Pcs, 10)
    assert.equal(day.lines[0].s2Pcs, 10)
    assert.equal(day.lines[0].backlogPcs, 20)
    assert.equal(day.lines[0].fullKanbanCount, 2)
    assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs, 40)
  })

  test('missing or invalid Cycle Time and packaging preserve all demand in backlog', () => {
    for (const cycleTimeSeconds of [null, 0, -1, Number.NaN]) {
      const result = computePlanAllocations([line('missing-ct', 'MISSING-CT', 15, 10, cycleTimeSeconds)])
      const day = result.dailyAllocations[0]
      assert.equal(day.allocationStatus, 'MASTER_DATA_MISSING')
      assert.equal(day.lines[0].backlogPcs, 15)
      assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs, 15)
    }

    const missingPackaging = computePlanAllocations([{
      ...line('missing-box', 'MISSING-BOX', 15, 10, 60),
      qtyPerKanban: null,
    }]).dailyAllocations[0]
    assert.equal(missingPackaging.allocationStatus, 'MASTER_DATA_MISSING')
    assert.equal(missingPackaging.lines[0].backlogPcs, 15)
    assert.equal(missingPackaging.lines[0].packagingBacklogPcs, 15)
  })
})

describe('Production Planning Core — regression: per-line breakdown (BUG 1)', () => {
  test('per-line s1Pcs/s2Pcs match shift allocation on a normal day', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 100, 10, 60)])
    const day = result.dailyAllocations[0]

    assert.equal(day.lines.length, 1)
    assert.equal(day.lines[0].s1Pcs, 50)
    assert.equal(day.lines[0].s2Pcs, 50)
    assert.equal(day.lines[0].backlogPcs, 0)

    // Per-line values match the per-part/per-shift aggregation
    const partS1 = day.partShiftAllocations
      .filter((p) => p.shift === 1)
      .reduce((s, p) => s + p.totalPcs, 0)
    const partS2 = day.partShiftAllocations
      .filter((p) => p.shift === 2)
      .reduce((s, p) => s + p.totalPcs, 0)
    assert.equal(day.lines[0].s1Pcs, partS1)
    assert.equal(day.lines[0].s2Pcs, partS2)
  })

  test('two lines on one date: per-line values stay independent', () => {
    const result = computePlanAllocations([
      line('l1', 'PART-A', 100, 10, 60),
      line('l2', 'PART-B', 40, 10, 30),
    ])
    const day = result.dailyAllocations[0]

    const l1 = day.lines.find((l) => l.lineId === 'l1')!
    const l2 = day.lines.find((l) => l.lineId === 'l2')!
    assert.equal(l1.partNumber, 'PART-A')
    assert.equal(l1.cycleTimeSeconds, 60)
    assert.equal(l1.totalMinutes, 100)
    assert.equal(l2.partNumber, 'PART-B')
    assert.equal(l2.cycleTimeSeconds, 30)
    assert.equal(l2.totalMinutes, 20)
    assert.equal(l1.s1Pcs + l1.s2Pcs, 100)
    assert.equal(l2.s1Pcs + l2.s2Pcs, 40)

    // Aggregated per-line pcs equal the part/shift aggregation
    const partPcs = day.partShiftAllocations.reduce((s, p) => s + p.totalPcs, 0)
    assert.equal(
      day.lines.reduce((s, l) => s + l.s1Pcs + l.s2Pcs + l.backlogPcs, 0),
      partPcs
    )
  })
})

describe('Production Planning Core — regression: backlog (BUG 2)', () => {
  test('normal day without overload: backlog is empty (Stage 1 §10.4)', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 100, 10, 60)])
    const day = result.dailyAllocations[0]

    assert.equal(day.allocationStatus, 'OK')
    assert.deepEqual(day.backlogUnits, [])
    assert.equal(result.weeklySummary.totalBacklogPcs, 0)
    assert.equal(result.weeklySummary.totalBacklogMinutes, 0)
  })

  test('overloaded day: backlog keeps Kanban indivisible within each shift capacity', () => {
    // 30 kanban × 50 pcs @ 60s = 30 unit × 50 min = 1500 min > 1250 max.
    // Per-shift capacities fit 24 full Kanban units (1200 min); remaining 6 stay backlog.
    const result = computePlanAllocations([line('l1', 'PART-A', 1500, 50, 60)])
    const day = result.dailyAllocations[0]

    assert.equal(day.allocationStatus, 'OVERLOAD')
    assert.equal(day.totalMinutes, 1500)
    assert.equal(day.overloadMinutes, 300)
    assert.equal(day.backlogUnits.length, 6)
    assert.equal(day.backlogUnits.reduce((s, u) => s + u.durationSeconds, 0) / 60, 300)
    assert.equal(
      day.s1Units.reduce((s, u) => s + u.durationSeconds, 0) / 60 +
        day.s2Units.reduce((s, u) => s + u.durationSeconds, 0) / 60,
      1200
    )
    // Per-line breakdown mirrors the allocation + backlog split
    assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs, 1200)
    assert.equal(day.lines[0].backlogPcs, 300)
  })

  test('single-shift overload: backlog covers excess above that shift max', () => {
    // S2 off: cap = 680. 25 kanban × 40 pcs @ 60s = 1000 min, excess 320 min
    // = exactly 8 units.
    const result = computePlanAllocations([line('l1', 'PART-A', 1000, 40, 60)], {
      activeShift: { s1Active: true, s2Active: false },
    })
    const day = result.dailyAllocations[0]

    assert.equal(day.allocationStatus, 'OVERLOAD')
    assert.equal(day.overloadMinutes, 320)
    assert.equal(day.backlogUnits.length, 8)
    assert.equal(day.s1Units.length, 17)
    assert.equal(day.lines[0].backlogPcs, 320)
  })

  test('no active shift capacity: demand becomes backlog, not overload', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 100, 10, 60)], {
      activeShift: { s1Active: false, s2Active: false },
      shiftCapacity: { s1: { normal: 0, overtime: 0, max: 0 }, s2: { normal: 0, overtime: 0, max: 0 } },
    })
    const day = result.dailyAllocations[0]

    assert.equal(day.allocationStatus, 'NO_ACTIVE_SHIFT')
    assert.equal(day.overloadMinutes, 0)
    assert.deepEqual(day.s1Units, [])
    assert.deepEqual(day.s2Units, [])
    assert.equal(day.lines[0].backlogPcs, 100)
    assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs, 0)
    assert.equal(day.warnings.filter((w) => w.startsWith('NO_ACTIVE_SHIFT:')).length, 1)
  })

  test('demand conservation: allocated + backlog = demand, normal and overload', () => {
    for (const { qty, qtyPerKanban } of [
      { qty: 100, qtyPerKanban: 10 },
      { qty: 1500, qtyPerKanban: 50 },
    ]) {
      const result = computePlanAllocations([line('l1', 'PART-A', qty, qtyPerKanban, 60)])
      const day = result.dailyAllocations[0]
      const allocatedPcs =
        day.s1Units.reduce((s, u) => s + u.pcs, 0) +
        day.s2Units.reduce((s, u) => s + u.pcs, 0)
      const backlogPcs = day.backlogUnits.reduce((s, u) => s + u.pcs, 0)
      assert.equal(allocatedPcs + backlogPcs, qty)
      assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs, qty)
    }
  })
})

describe('Production Planning Core — weekly order / 8:7 shift / packaging boxes', () => {
  const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']

  function weeklyLine(
    id: string,
    partNumber: string,
    qty: number,
    qtyPerKanban: number,
    dayQty?: number[],
  ): PlanningLineInput {
    const dailyQty = dayQty ?? distributeDays(qty, dates, qtyPerKanban).map((day) => day.customerCollectQty)
    return {
      id,
      partNumber,
      customerCollectQty: qty,
      qtyPerKanban,
      cycleTimeSeconds: 60,
      days: dates.map((collectDate, index) => ({
        id: `${id}-${index}`,
        lineId: id,
        collectDate,
        customerCollectQty: dailyQty[index] ?? 0,
      })),
    }
  }

  test('75110C000P keeps Qty Collect target on each date and splits boxes 8:7', () => {
    const result = computePlanAllocations([
      weeklyLine('daily', '75110C000P', 250, 25, [75, 75, 50, 50]),
    ])

    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs]),
      [[50, 25], [50, 25], [25, 25], [25, 25]],
    )
    assert.deepEqual(
      result.dailyAllocations.map((day) => day.lines[0].plannedQtyPcs),
      [75, 75, 50, 50],
    )
    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].roundedTargetPcs, day.lines[0].roundingPcs]),
      [[75, 0], [75, 0], [50, 0], [50, 0]],
    )
    assert.equal(result.dailyAllocations.flatMap((day) => [...day.s1Units, ...day.s2Units]).length, 10)
    assert.equal(result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].backlogPcs, 0), 0)
  })

  test('exposes rounded target separately from Qty Collect and capacity backlog', () => {
    const full = computePlanAllocations([
      weeklyLine('round-full', 'PN-ROUND-FULL', 114, 10, [114, 0, 0, 0]),
    ]).dailyAllocations[0].lines[0]
    assert.deepEqual(
      [full.roundedTargetPcs, full.roundingPcs, full.plannedQtyPcs, full.backlogPcs],
      [120, 6, 120, 0],
    )

    const limited = computePlanAllocations([
      weeklyLine('round-limited', 'PN-ROUND-LIMITED', 114, 10, [114, 0, 0, 0]),
    ], {
      shiftCapacity: {
        s1: { normal: 60, overtime: 0, max: 60 },
        s2: { normal: 50, overtime: 0, max: 50 },
      },
    }).dailyAllocations[0].lines[0]
    assert.deepEqual(
      [limited.roundedTargetPcs, limited.roundingPcs, limited.plannedQtyPcs, limited.backlogPcs],
      [120, 6, 110, 10],
    )
  })

  test('per-date non-box demand rounds up once and keeps excess on that date', () => {
    const result = computePlanAllocations([
      weeklyLine('round', 'PN-ROUND', 30, 25, [30, 0, 0, 0]),
    ])

    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs, day.lines[0].backlogPcs]),
      [[25, 25, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
    )
  })

  test('capacity shortage stays as backlog on its Qty Collect date', () => {
    const result = computePlanAllocations([
      weeklyLine('capacity', 'PN-CAPACITY', 250, 25, [75, 75, 50, 50]),
    ], {
      shiftCapacity: {
        s1: { normal: 25, overtime: 0, max: 25 },
        s2: { normal: 25, overtime: 0, max: 25 },
      },
    })

    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].plannedQtyPcs, day.lines[0].backlogPcs]),
      [[50, 25], [50, 25], [50, 0], [50, 0]],
    )
  })

  test('non-working date demand stays unallocated instead of moving to a working date', () => {
    const result = computePlanAllocations([
      {
        id: 'weekend',
        partNumber: 'PN-WEEKEND',
        customerCollectQty: 125,
        qtyPerKanban: 25,
        cycleTimeSeconds: 60,
        days: [
          { id: 'friday', lineId: 'weekend', collectDate: '2026-12-18', customerCollectQty: 50 },
          { id: 'saturday', lineId: 'weekend', collectDate: '2026-12-19', customerCollectQty: 75 },
        ],
      },
    ])

    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].plannedQtyPcs, day.lines[0].backlogPcs]),
      [[50, 0], [0, 75]],
    )
  })

  test('example A: 1170 pcs / 4 dates follows saved Qty Collect without weekly overproduction', () => {
    const result = computePlanAllocations([weeklyLine('a', 'PN-A', 1170, 39)])
    assert.equal(result.dailyAllocations.length, 4)
    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs]),
      [[156, 156], [156, 156], [156, 117], [156, 117]],
    )
    const planned = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0)
    assert.equal(planned, 1170)
    assert.equal(result.weeklySummary.totalBacklogPcs, 0)
  })

  test('example B: 1365 pcs / 4 dates follows saved Qty Collect', () => {
    const result = computePlanAllocations([weeklyLine('b', 'PN-B', 1365, 39)])
    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs]),
      [[195, 156], [195, 156], [195, 156], [156, 156]],
    )
    const planned = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0)
    assert.equal(planned, 1365)
  })

  test('example C: 500 pcs / 4 dates rounds daily demand independently', () => {
    const result = computePlanAllocations([weeklyLine('c', 'PN-C', 500, 39)])
    assert.deepEqual(result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs]), [
      [78, 78], [78, 39], [78, 39], [78, 39],
    ])
    const planned = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0)
    assert.equal(planned, 507)
    assert.equal(planned - 500, 7)
  })

  test('half-up 8:7 box split is applied to each saved date target', () => {
    const result = computePlanAllocations([weeklyLine('half', 'PN-HALF', 60, 16)])
    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs]),
      [[16, 0], [16, 0], [16, 0], [16, 0]],
    )
    assert.ok(result.dailyAllocations.flatMap((day) => [...day.s1Units, ...day.s2Units])
      .every((unit) => !unit.isPartial && unit.pcs === 16))
    assert.equal(result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0), 64)
  })

  test('single active shift receives every saved date target', () => {
    const result = computePlanAllocations([weeklyLine('s1', 'PN-S1', 1170, 39)], {
      activeShift: { s1Active: true, s2Active: false },
    })
    assert.deepEqual(
      result.dailyAllocations.map((day) => [day.lines[0].s1Pcs, day.lines[0].s2Pcs]),
      [[312, 0], [312, 0], [273, 0], [273, 0]],
    )
    assert.ok(result.dailyAllocations.every((day) => day.s2Allocation === null))
    assert.equal(result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0), 1170)
  })

  test('multi-PN targets are calculated per PN, then summed per shift and day', () => {
    const result = computePlanAllocations([
      weeklyLine('a', 'PN-A', 1170, 39),
      weeklyLine('c', 'PN-C', 500, 39),
    ])
    for (const [index, day] of result.dailyAllocations.entries()) {
      const a = day.lines.find((line) => line.partNumber === 'PN-A')!
      const c = day.lines.find((line) => line.partNumber === 'PN-C')!
      assert.deepEqual([a.s1Pcs, a.s2Pcs], index < 2 ? [156, 156] : [156, 117])
      assert.deepEqual([c.s1Pcs, c.s2Pcs], index === 0 ? [78, 78] : [78, 39])
    }
  })

  test('no active shift keeps weekly demand in backlog without inventing production', () => {
    const result = computePlanAllocations([weeklyLine('none', 'PN-NONE', 500, 39)], {
      activeShift: { s1Active: false, s2Active: false },
      shiftCapacity: { s1: { normal: 0, overtime: 0, max: 0 }, s2: { normal: 0, overtime: 0, max: 0 } },
    })
    assert.ok(result.dailyAllocations.every((day) => day.allocationStatus === 'NO_ACTIVE_SHIFT'))
    assert.equal(result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0), 0)
    assert.equal(result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].backlogPcs, 0), 500)
  })

  test('capacity shortage after target rounding becomes backlog, not lower demand', () => {
    const result = computePlanAllocations([weeklyLine('cap', 'PN-CAP', 500, 39)], {
      shiftCapacity: {
        s1: { normal: 39, overtime: 0, max: 39 },
        s2: { normal: 39, overtime: 0, max: 39 },
      },
    })
    const planned = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0)
    const backlog = result.dailyAllocations.reduce((sum, day) => sum + day.lines[0].backlogPcs, 0)
    assert.equal(planned + backlog, 507)
    assert.ok(backlog > 0)
    assert.ok(result.weeklySummary.daysWithOverload > 0)
  })

  test('partial-box option never splits saved date targets', () => {
    const input = weeklyLine('partial', 'PN-PARTIAL', 15, 16)
    for (const allowPartialBoxes of [false, true]) {
      const days = computePlanAllocations([input], { allowPartialBoxes }).dailyAllocations
      assert.equal(days.reduce((sum, day) => sum + day.lines[0].plannedQtyPcs, 0), 16)
      assert.deepEqual(days.map((day) => day.lines[0].s1Pcs), [16, 0, 0, 0])
      assert.ok(days.flatMap((day) => [...day.s1Units, ...day.s2Units]).every(
        (unit) => !unit.isPartial && unit.pcs === 16,
      ))
    }
  })
})

describe('Production Planning Core — regression: plannedQtyPcs (PQ-01 Opsi C) & line without units (PQ-02 Opsi A)', () => {
  test('PQ-01 C: plannedQtyPcs equals s1Pcs + s2Pcs on normal day (no backlog)', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 600, 10, 60)])
    for (const day of result.dailyAllocations) {
      assert.equal(day.lines[0].plannedQtyPcs, day.lines[0].s1Pcs + day.lines[0].s2Pcs)
      assert.equal(day.lines[0].backlogPcs, 0)
    }
  })

  test('PQ-01 C: sum of plannedQtyPcs + backlogPcs across all days equals weekly demand (600)', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 600, 10, 60)])
    const sumPlanned = result.dailyAllocations.reduce((s, d) => s + d.lines[0].plannedQtyPcs, 0)
    const sumBacklog = result.dailyAllocations.reduce((s, d) => s + d.lines[0].backlogPcs, 0)
    assert.equal(sumPlanned + sumBacklog, 600)
  })

  test('PQ-01 C: overload day — plannedQtyPcs < daily demand, backlogPcs > 0, planned + backlog = daily demand', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 1500, 50, 60)])
    const day = result.dailyAllocations[0]
    const dailyDemand = day.lines[0].s1Pcs + day.lines[0].s2Pcs + day.lines[0].backlogPcs
    assert.ok(day.lines[0].plannedQtyPcs < dailyDemand)
    assert.ok(day.lines[0].backlogPcs > 0)
    assert.equal(day.lines[0].plannedQtyPcs + day.lines[0].backlogPcs, dailyDemand)
  })

  test('saved daily Qty Collect targets do not get averaged again', () => {
    const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']
    const dailyQty = [101, 101, 100, 100, 100, 100]
    const lineWithDays: PlanningLineInput = {
      id: 'l1',
      partNumber: 'PART-A',
      customerCollectQty: 602,
      qtyPerKanban: 1,
      cycleTimeSeconds: 60,
      days: dates.map((d, i) => ({
        id: `l1-${d}`,
        lineId: 'l1',
        collectDate: d,
        customerCollectQty: dailyQty[i],
      })),
    }
    const result = computePlanAllocations([lineWithDays], { workdays: [1, 2, 3, 4, 5, 6], holidays: [] })
    const dailyPlanned = result.dailyAllocations.map((d) => d.lines[0].plannedQtyPcs)
    assert.deepEqual(dailyPlanned, dailyQty)
    const sumPlanned = dailyPlanned.reduce((a, b) => a + b, 0)
    assert.equal(sumPlanned, 602)
    assert.equal(result.weeklySummary.totalBacklogPcs, 0)
  })

  test('PQ-02 A: line without units on a date still appears with zeros', () => {
    // Two lines across 2 dates: l2 only has demand on first date
    const lines: PlanningLineInput[] = [
      {
        id: 'l1',
        partNumber: 'P1',
        customerCollectQty: 200,
        qtyPerKanban: 10,
        cycleTimeSeconds: 60,
        days: [
          { id: 'l1-2026-12-14', lineId: 'l1', collectDate: '2026-12-14', customerCollectQty: 100 },
          { id: 'l1-2026-12-15', lineId: 'l1', collectDate: '2026-12-15', customerCollectQty: 100 },
        ],
      },
      {
        id: 'l2',
        partNumber: 'P2',
        customerCollectQty: 100,
        qtyPerKanban: 10,
        cycleTimeSeconds: 60,
        days: [
          { id: 'l2-2026-12-14', lineId: 'l2', collectDate: '2026-12-14', customerCollectQty: 100 },
          // No day for 2026-12-15 → l2 has no units on that date
        ],
      },
    ]
    const result = computePlanAllocations(lines)
    const day = result.dailyAllocations.find((d) => d.collectDate === '2026-12-15')
    if (!day) throw new Error('Expected 2026-12-15 in dailyAllocations')
    const l2 = day.lines.find((l) => l.lineId === 'l2')
    assert.ok(l2, 'Line l2 should exist in lines for every date')
    assert.equal(l2.plannedQtyPcs, 0)
    assert.equal(l2.s1Pcs, 0)
    assert.equal(l2.s2Pcs, 0)
    assert.equal(l2.backlogPcs, 0)
  })
})
