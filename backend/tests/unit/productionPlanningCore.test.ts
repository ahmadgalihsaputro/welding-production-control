import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  computePlanAllocations,
  type PlanningLineInput,
} from '../../src/lib/productionPlanningCore.js'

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
  test('single part: 100 pcs at 60s = 100 min, split 8/2 kanban across S1/S2', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 100, 10, 60)])

    assert.equal(result.dailyAllocations.length, 1)
    const day = result.dailyAllocations[0]
    assert.equal(day.collectDate, '2026-12-14')
    assert.equal(day.productionDate, '2026-12-14')
    assert.equal(day.totalMinutes, 100)
    assert.equal(day.allocationStatus, 'OK')
    assert.equal(day.s1Units.reduce((s, u) => s + u.pcs, 0), 80)
    assert.equal(day.s2Units.reduce((s, u) => s + u.pcs, 0), 20)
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

describe('Production Planning Core — regression: per-line breakdown (BUG 1)', () => {
  test('per-line s1Pcs/s2Pcs match shift allocation on a normal day', () => {
    const result = computePlanAllocations([line('l1', 'PART-A', 100, 10, 60)])
    const day = result.dailyAllocations[0]

    assert.equal(day.lines.length, 1)
    assert.equal(day.lines[0].s1Pcs, 80)
    assert.equal(day.lines[0].s2Pcs, 20)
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

  test('overloaded day: backlog holds only the DP-selected units', () => {
    // 30 kanban × 50 pcs @ 60s = 30 unit × 50 min = 1500 min > 1250 max.
    // Excess = 250 min = exactly 5 units; DP picks those, 25 units allocated.
    const result = computePlanAllocations([line('l1', 'PART-A', 1500, 50, 60)])
    const day = result.dailyAllocations[0]

    assert.equal(day.allocationStatus, 'OVERLOAD')
    assert.equal(day.totalMinutes, 1500)
    assert.equal(day.overloadMinutes, 250)
    assert.equal(day.backlogUnits.length, 5)
    assert.equal(day.backlogUnits.reduce((s, u) => s + u.durationSeconds, 0) / 60, 250)
    assert.equal(
      day.s1Units.reduce((s, u) => s + u.durationSeconds, 0) / 60 +
        day.s2Units.reduce((s, u) => s + u.durationSeconds, 0) / 60,
      1250
    )
    // Per-line breakdown mirrors the allocation + backlog split
    assert.equal(day.lines[0].s1Pcs + day.lines[0].s2Pcs, 1250)
    assert.equal(day.lines[0].backlogPcs, 250)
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

  test('PQ-01 C: uneven split — 602 pcs over 6 days (101, 101, 100, 100, 100, 100) conserved', () => {
    // Manually create 6 working days with uneven split from splitEvenly(602, 6)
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
    const result = computePlanAllocations([lineWithDays])
    const dailyPlanned = result.dailyAllocations.map((d) => d.lines[0].plannedQtyPcs)
    assert.deepEqual(dailyPlanned.sort((a, b) => a - b), [100, 100, 100, 100, 101, 101])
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
