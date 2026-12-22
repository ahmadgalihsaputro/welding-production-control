/**
 * Stage 4 performance sanity (Section 6): DP input near the guard limit.
 * Measures wall-clock time of buildKanbanUnits + loadLevelingDays +
 * allocateDayToShifts + selectBacklogDP for 200-unit, multi-part, multi-date
 * input. Generous bound: this guards against pathological regressions, not a
 * benchmark. Memory not asserted (node exposes stable RSS only via GC hooks).
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildKanbanUnits,
  allocateDayToShifts,
  selectBacklogDP,
  loadLevelingDays,
  type KanbanUnit,
} from '../../src/modules/weekly-plan/kanbanAllocation.js'

const BOTH = { s1Active: true, s2Active: true }

// ~200 units total across 3 parts and 5 production dates (workdays Mon-Sat)
function buildDates(): Map<string, KanbanUnit[]> {
  const m = new Map<string, KanbanUnit[]>()
  // 5 working days: 2026-12-14 (Mon) .. 2026-12-18 (Fri)
  const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
  // per date: 40 + 30 + 30 units (60s, 90s, 120s cycle) = 100 units/date * 5 dates = 500 — too many.
  // DP guard is per-day: keep ~40+30+30... use per date 13+13+14 = 40 units/date → 200 total.
  const parts = [
    { pn: 'PART-A', cycle: 60, qty: 13, k: 10 },
    { pn: 'PART-B', cycle: 90, qty: 13, k: 10 },
    { pn: 'PART-C', cycle: 120, qty: 14, k: 10 },
  ]
  for (const date of dates) {
    const units: KanbanUnit[] = []
    for (const p of parts) {
      const built = buildKanbanUnits({
        partNumber: p.pn,
        customerCollectQty: p.qty * p.k,
        qtyPerKanban: p.k,
        cycleTimeSeconds: p.cycle,
        deadline: date,
      })
      units.push(...built.units)
    }
    m.set(date, units)
  }
  return m
}

describe('Stage 4 performance near DP guard limit', () => {
  test('5 dates × 40 units each: leveling + allocation + backlog under 10s', () => {
    const unitsByDate = buildDates()
    const totalUnits = [...unitsByDate.values()].reduce((a, u) => a + u.length, 0)
    assert.equal(totalUnits, 200)

    const t0 = performance.now()
    const { dayAllocations } = loadLevelingDays({
      unitsByDate,
      workdays: [1, 2, 3, 4, 5, 6],
      holidays: [],
    })
    for (const [, dayAlloc] of dayAllocations) {
      const totalSeconds = dayAlloc.units.reduce((s, u) => s + u.durationSeconds, 0)
      const totalMinutes = totalSeconds / 60
      const phase = totalMinutes > 1250 ? 'overload' : totalMinutes > 900 ? 'overtime' : 'normal'
      const r = allocateDayToShifts({ units: dayAlloc.units, totalMinutes, phase, activeShift: BOTH })
      if (phase === 'overload') {
        selectBacklogDP({
          units: r.s1Units.concat(r.s2Units),
          excessMinutes: totalMinutes - 1250,
        })
      }
    }
    const elapsed = performance.now() - t0

    // 200 units ≈ 2400 min total ≈ 480 min/day: DP runs per day on ≤40 units.
    console.log(`    perf: 200 units / 5 dates in ${elapsed.toFixed(1)} ms`)
    assert.ok(elapsed < 10_000, `allocation took ${elapsed.toFixed(0)} ms, expected < 10000 ms`)
  })

  test('single day at DP guard boundary: 200 units, overload path', () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 100; i++) units.push(mkA(i, 60))
    for (let i = 0; i < 100; i++) units.push(mkA(i, 120))
    const totalMinutes = units.reduce((s, u) => s + u.durationSeconds, 0) / 60
    assert.equal(totalMinutes, 3000) // forced overload: excess 1750

    const t0 = performance.now()
    selectBacklogDP({ units, excessMinutes: 1750 })
    const elapsed = performance.now() - t0

    console.log(`    perf: backlog DP 200 units / excess 1750 min in ${elapsed.toFixed(1)} ms`)
    assert.ok(elapsed < 10_000, `backlog DP took ${elapsed.toFixed(0)} ms, expected < 10000 ms`)
  })
})

function mkA(seq: number, cycle: number): KanbanUnit {
  return {
    partNumber: cycle === 60 ? 'PART-A' : 'PART-B',
    sequence: seq,
    pcs: 10,
    durationSeconds: 10 * cycle,
    durationMinutes: (10 * cycle) / 60,
    deadline: null,
    isPartial: false,
  }
}
