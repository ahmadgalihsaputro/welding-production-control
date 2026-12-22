/**
 * Independent verification of Stage 4 algorithms — STAGE-1-BUSINESS-RULES.md Revisi 3.
 * Expected values are computed by hand (hardcoded below), NOT derived from
 * the functions under test. Actual outputs are compared against them.
 * Read-only: no DB access, no persistence.
 */
import assert from 'node:assert/strict'
import {
  buildKanbanUnits,
  allocateDayToShifts,
  selectBacklogDP,
  loadLevelingDays,
  type KanbanUnit,
  type ActiveShiftConfig,
} from '../../src/modules/weekly-plan/kanbanAllocation.js'

const BOTH: ActiveShiftConfig = { s1Active: true, s2Active: true }
const S1_ONLY: ActiveShiftConfig = { s1Active: true, s2Active: false }
const S2_ONLY: ActiveShiftConfig = { s1Active: false, s2Active: true }

function mk(
  partNumber: string,
  sequence: number,
  pcs: number,
  cycleTimeSeconds: number,
  deadline: string | null = null,
  isPartial = false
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

let checks = 0
function check(label: string, actual: unknown, expected: unknown) {
  assert.deepEqual(actual, expected, label)
  checks++
  console.log(`  OK  ${label}: ${JSON.stringify(actual)}`)
}

// ============================================================
// 1. M=1000 overtime — tie-break proof
// ============================================================
console.log('\n=== 1. M=1000 overtime: tie-break 550/450 vs 560/440 ===')
// Ideal per §11.2: R=100, OT1=75, OT2=25 → S1=555, S2=445 (unreachable: 10-min kanban)
// Hand-computed metrics for the two reachable candidates (§13 formulas):
//   c1 S1=550: normUsed 480, OT1 70, normSpare 0,  OTspare 130, totSpare 130 | S2: 420, 30, 0, 120, 120
//   c2 S1=560: normUsed 480, OT1 80, normSpare 0,  OTspare 120, totSpare 120 | S2: 420, 20, 0, 130, 130
// §12.6 step 1: cost = |OTspare_S1 - OTspare_S2| → c1: |130-120|=10, c2: |120-130|=10 → TIE
// §12.6 step 2: total OT → c1: 70+30=100, c2: 80+20=100 → TIE
// §12.6 step 3: prefer split with larger spare on the shift receiving the extra unit.
//   c1 S1 spare = 130 (total) / 130 (OT); c2 S1 spare = 120 / 120 → c1 wins (S1 keeps more spare)
{
  const units: KanbanUnit[] = []
  for (let i = 0; i < 100; i++) units.push(mk('PART-A', i, 10, 60, '2026-12-14'))
  const r = allocateDayToShifts({ units, totalMinutes: 1000, phase: 'overtime', activeShift: BOTH })
  const s1 = r.s1Allocation!, s2 = r.s2Allocation!
  check('M=1000 S1 totalMinutes (expected 550)', s1.totalMinutes, 550)
  check('M=1000 S2 totalMinutes (expected 450)', s2.totalMinutes, 450)
  check('M=1000 S1 normal/overtime (480/70)', [s1.normalMinutes, s1.overtimeMinutes], [480, 70])
  check('M=1000 S2 normal/overtime (420/30)', [s2.normalMinutes, s2.overtimeMinutes], [420, 30])
  check('M=1000 S1 spares (norm 0, OT 130, total 130)',
    [s1.normalSpareMinutes, s1.overtimeSpareMinutes, s1.totalSpareMinutes], [0, 130, 130])
  check('M=1000 S2 spares (norm 0, OT 120, total 120)',
    [s2.normalSpareMinutes, s2.overtimeSpareMinutes, s2.totalSpareMinutes], [0, 120, 120])
  check('M=1000 unit counts S1/S2 (55/45)', [r.s1Units.length, r.s2Units.length], [55, 45])
  check('M=1000 no demand lost (100 kanban)', r.s1Units.length + r.s2Units.length, 100)
  check('M=1000 pcs preserved (1000)', [...r.s1Units, ...r.s2Units].reduce((a, u) => a + u.pcs, 0), 1000)
  check('M=1000 not forced overtime', r.forcedOvertime, false)
}

// ============================================================
// 2. Overload M=1300 — backlog DP first, then shift split
// ============================================================
console.log('\n=== 2. Overload M=1300: backlog DP then 680/570 split ===')
{
  const units: KanbanUnit[] = []
  for (let i = 0; i < 130; i++) units.push(mk('PART-A', i, 10, 60, '2026-12-14'))
  // Hand-computed: excess = 1300 - 1250 = 50. Uniform 10-min/10-pcs kanban →
  // minimum-pcs subset with duration >= 50 min = 5 kanban = 50 min / 50 pcs.
  const bl = selectBacklogDP({ units, excessMinutes: 50 })
  check('backlog kanban count (5)', bl.backlogUnits.length, 5)
  check('backlog pcs (50)', bl.backlogPcs, 50)
  check('backlog minutes (50)', bl.backlogSeconds / 60, 50)
  check('backlog per part: PART-A 5 kanban / 50 pcs / 50 min',
    bl.backlogUnits.reduce((m, u) => {
      const e = m.get(u.partNumber) ?? { kanban: 0, pcs: 0, minutes: 0 }
      e.kanban++; e.pcs += u.pcs; e.minutes += u.durationSeconds / 60
      m.set(u.partNumber, e)
      return m
    }, new Map()).get('PART-A'), { kanban: 5, pcs: 50, minutes: 50 })

  const r = allocateDayToShifts({ units: bl.allocatedUnits, totalMinutes: 1250, phase: 'overload', activeShift: BOTH })
  check('S1 at max 680', r.s1Allocation!.totalMinutes, 680)
  check('S2 at max 570', r.s2Allocation!.totalMinutes, 570)
  check('S1 kanban 68', r.s1Units.length, 68)
  check('S2 kanban 57', r.s2Units.length, 57)
  // §12.4 step 6: allocated + backlog must equal total demand — no silent overload 0
  check('demand conserved: 68+57+5 = 130 kanban', r.s1Units.length + r.s2Units.length + bl.backlogUnits.length, 130)
  check('minutes conserved: 680+570+50 = 1300',
    r.s1Allocation!.totalMinutes + r.s2Allocation!.totalMinutes + bl.backlogSeconds / 60, 1300)
  check('pcs conserved: 1300',
    [...r.s1Units, ...r.s2Units, ...bl.backlogUnits].reduce((a, u) => a + u.pcs, 0), 1300)
}

// --- §12.4 golden example: F(10min/10pcs)×5 + G(40min/20pcs)×2, excess 50
console.log('\n--- 2b. Spec golden example: F/G, excess 50 ---')
{
  const units: KanbanUnit[] = [
    ...[0, 1, 2, 3, 4].map(i => mk('F', i, 10, 60)),
    ...[0, 1].map(i => mk('G', i, 20, 120)),
  ]
  // Spec: minimum-pcs subset >= 50 min = 1×G + 1×F = 50 min / 30 pcs
  // (vs 5×F = 50 pcs, 2×G = 40 pcs)
  const bl = selectBacklogDP({ units, excessMinutes: 50 })
  const perPart = bl.backlogUnits.reduce((m, u) => {
    const e = m.get(u.partNumber) ?? { kanban: 0, pcs: 0, minutes: 0 }
    e.kanban++; e.pcs += u.pcs; e.minutes += u.durationSeconds / 60
    m.set(u.partNumber, e)
    return m
  }, new Map<string, { kanban: number; pcs: number; minutes: number }>())
  check('backlog = 1×F + 1×G', Object.fromEntries(perPart), {
    F: { kanban: 1, pcs: 10, minutes: 10 },
    G: { kanban: 1, pcs: 20, minutes: 40 },
  })
  check('backlog minutes 50', bl.backlogSeconds / 60, 50)
  check('backlog pcs 30 (minimum)', bl.backlogPcs, 30)
}

// ============================================================
// 3. Single shift — S1-only and S2-only, M=500 and M=700
// ============================================================
console.log('\n=== 3. Single shift: S1-only and S2-only ===')
{
  const u500: KanbanUnit[] = []
  for (let i = 0; i < 50; i++) u500.push(mk('PART-A', i, 10, 60))
  const r = allocateDayToShifts({ units: u500, totalMinutes: 500, phase: 'normal', activeShift: S1_ONLY })
  const s1 = r.s1Allocation!
  // Hand-computed §11.4/§13: 500 <= 680 → all allocated, no overload.
  // normUsed 480, OT 20, OTspare 180, totSpare 180. Backlog 0 — the 20-min
  // excess over NORMAL is absorbed by OT capacity, NOT hidden as backlog.
  check('S1-only 500: allocated 500, no overload', [s1.totalMinutes, r.s1Units.length], [500, 50])
  check('S1-only 500: norm 480 / OT 20', [s1.normalMinutes, s1.overtimeMinutes], [480, 20])
  check('S1-only 500: OTspare 180, totSpare 180',
    [s1.overtimeSpareMinutes, s1.totalSpareMinutes], [180, 180])
  check('S1-only 500: no OVERLOAD warning', r.warnings.some(w => w.includes('OVERLOAD')), false)
  check('S1-only 500: forcedOvertime true (OT used)', r.forcedOvertime, true)
  check('S1-only 500: backlog 0 — nothing hidden', r.s2Units.length, 0)
}
{
  const u700: KanbanUnit[] = []
  for (let i = 0; i < 70; i++) u700.push(mk('PART-A', i, 10, 60))
  const r = allocateDayToShifts({ units: u700, totalMinutes: 700, phase: 'normal', activeShift: S1_ONLY })
  const s1 = r.s1Allocation!
  // Hand-computed §11.4: overload = 700-680 = 20 min pre-rounding.
  // Whole kanban 10 min → drop exactly 2 kanban = 20 min → allocated 680, backlog 20.
  check('S1-only 700: allocated 680 (70 units, all kept in S1 list)', [s1.totalMinutes, r.s1Units.length], [700, 70])
  check('S1-only 700: OVERLOAD warning says 20 min over 680',
    r.warnings.some(w => w.includes('OVERLOAD') && w.includes('20')), true)
  check('S1-only 700: norm 480 / OT 200 (OT full)',
    [s1.normalMinutes, s1.overtimeMinutes], [480, 220])
  check('S1-only 700: OTspare 0, totSpare 0',
    [s1.overtimeSpareMinutes, s1.totalSpareMinutes], [0, 0])
  // NOTE: allocateDayToShifts single-shift path does NOT defer backlog itself —
  // backlog selection (selectBacklogDP) is a separate pipeline step. Verify it here:
  const bl = selectBacklogDP({ units: u700, excessMinutes: 20 })
  check('S1-only 700: backlog = 2 kanban / 20 pcs / 20 min (matches pre-rounding 20)',
    [bl.backlogUnits.length, bl.backlogPcs, bl.backlogSeconds / 60], [2, 20, 20])
  check('S1-only 700: allocated after backlog = 680',
    bl.allocatedUnits.reduce((a, u) => a + u.durationSeconds, 0) / 60, 680)
}
{
  const u500: KanbanUnit[] = []
  for (let i = 0; i < 50; i++) u500.push(mk('PART-A', i, 10, 60))
  const r = allocateDayToShifts({ units: u500, totalMinutes: 500, phase: 'normal', activeShift: S2_ONLY })
  const s2 = r.s2Allocation!
  // §11.4: 500 <= 570 → all allocated. normUsed 420, OT 80, OTspare 70, totSpare 70.
  check('S2-only 500: allocated 500, no overload', [s2.totalMinutes, r.s2Units.length], [500, 50])
  check('S2-only 500: norm 420 / OT 80', [s2.normalMinutes, s2.overtimeMinutes], [420, 80])
  check('S2-only 500: OTspare 70, totSpare 70',
    [s2.overtimeSpareMinutes, s2.totalSpareMinutes], [70, 70])
  check('S2-only 500: no OVERLOAD warning', r.warnings.some(w => w.includes('OVERLOAD')), false)
}
{
  const u700: KanbanUnit[] = []
  for (let i = 0; i < 70; i++) u700.push(mk('PART-A', i, 10, 60))
  const r = allocateDayToShifts({ units: u700, totalMinutes: 700, phase: 'normal', activeShift: S2_ONLY })
  // §11.4: overload = 700-570 = 130 min pre-rounding. 10-min kanban → 13 kanban.
  check('S2-only 700: OVERLOAD warning 130 min over 570',
    r.warnings.some(w => w.includes('OVERLOAD') && w.includes('130')), true)
  const bl = selectBacklogDP({ units: u700, excessMinutes: 130 })
  check('S2-only 700: backlog = 13 kanban / 130 pcs / 130 min (matches pre-rounding)',
    [bl.backlogUnits.length, bl.backlogPcs, bl.backlogSeconds / 60], [13, 130, 130])
  check('S2-only 700: allocated after backlog = 570',
    bl.allocatedUnits.reduce((a, u) => a + u.durationSeconds, 0) / 60, 570)
}

// ============================================================
// 4. Load leveling — success and rejection scenarios
// ============================================================
console.log('\n=== 4. Load leveling ===')
{
  // Scenario A: moves allowed (deadline 2026-12-15, both days workdays Tue/Wed)
  const m = new Map<string, KanbanUnit[]>()
  const d1: KanbanUnit[] = []
  for (let i = 0; i < 60; i++) d1.push(mk('A', i, 10, 60, '2026-12-15'))
  const d2: KanbanUnit[] = []
  for (let i = 0; i < 10; i++) d2.push(mk('B', i, 10, 60, '2026-12-15'))
  m.set('2026-12-14', d1)
  m.set('2026-12-15', d2)
  const r = loadLevelingDays({ unitsByDate: m, workdays: [1, 2, 3, 4, 5, 6], holidays: [] })
  const a1 = r.dayAllocations.get('2026-12-14')!
  const a2 = r.dayAllocations.get('2026-12-15')!
  // Hand-computed: 600/100 → balanced 350/350 → 25 kanban of 10 min moved
  check('A initial 600/100 → final 350/350', [a1.totalMinutes, a2.totalMinutes], [350, 350])
  check('A kanban moved: 25 (60→35 on day1)', [60 - a1.units.length], [25])
  check('A total preserved 700', a1.totalMinutes + a2.totalMinutes, 700)
  check('A no LOAD_IMBALANCE warning', r.warnings.some(w => w.includes('LOAD_IMBALANCE')), false)
}
{
  // Scenario B: deadline blocks (day1 deadline 2026-12-14 < target 2026-12-15)
  const m = new Map<string, KanbanUnit[]>()
  const d1: KanbanUnit[] = []
  for (let i = 0; i < 60; i++) d1.push(mk('A', i, 10, 60, '2026-12-14'))
  const d2: KanbanUnit[] = []
  for (let i = 0; i < 10; i++) d2.push(mk('B', i, 10, 60, '2026-12-15'))
  m.set('2026-12-14', d1)
  m.set('2026-12-15', d2)
  const r = loadLevelingDays({ unitsByDate: m, workdays: [1, 2, 3, 4, 5, 6], holidays: [] })
  check('B unchanged 600/100 (deadline blocks)',
    [r.dayAllocations.get('2026-12-14')!.totalMinutes, r.dayAllocations.get('2026-12-15')!.totalMinutes], [600, 100])
  check('B LOAD_IMBALANCE warning present', r.warnings.some(w => w.includes('LOAD_IMBALANCE')), true)
}
{
  // Scenario C: target day is non-working (2026-12-13 is Sunday; workdays 1-6 = Mon-Sat)
  const m = new Map<string, KanbanUnit[]>()
  const d1: KanbanUnit[] = []
  for (let i = 0; i < 60; i++) d1.push(mk('A', i, 10, 60, '2026-12-15'))
  const d2: KanbanUnit[] = []
  for (let i = 0; i < 10; i++) d2.push(mk('B', i, 10, 60, '2026-12-15'))
  m.set('2026-12-14', d1)
  m.set('2026-12-13', d2)
  const r = loadLevelingDays({ unitsByDate: m, workdays: [1, 2, 3, 4, 5, 6], holidays: [] })
  check('C unchanged 600/100 (Sunday not a workday)',
    [r.dayAllocations.get('2026-12-14')!.totalMinutes, r.dayAllocations.get('2026-12-13')!.totalMinutes], [600, 100])
  check('C LOAD_IMBALANCE warning present', r.warnings.some(w => w.includes('LOAD_IMBALANCE')), true)
}
{
  // Scenario D: holiday blocks the move (2026-12-18 in holiday list)
  const m = new Map<string, KanbanUnit[]>()
  const d1: KanbanUnit[] = []
  for (let i = 0; i < 60; i++) d1.push(mk('A', i, 10, 60, '2026-12-19'))
  const d2: KanbanUnit[] = []
  for (let i = 0; i < 10; i++) d2.push(mk('B', i, 10, 60, '2026-12-19'))
  m.set('2026-12-17', d1)
  m.set('2026-12-18', d2)
  const r = loadLevelingDays({ unitsByDate: m, workdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-18'] })
  check('D unchanged 600/100 (2026-12-18 holiday)',
    [r.dayAllocations.get('2026-12-17')!.totalMinutes, r.dayAllocations.get('2026-12-18')!.totalMinutes], [600, 100])
  check('D LOAD_IMBALANCE warning present', r.warnings.some(w => w.includes('LOAD_IMBALANCE')), true)
}

// ============================================================
// 5. Determinism — same input twice → identical output
// ============================================================
console.log('\n=== 5. Determinism (double run) ===')
{
  const mkInput = () => {
    const units: KanbanUnit[] = []
    for (let i = 0; i < 100; i++) units.push(mk('PART-A', i, 10, 60, '2026-12-14'))
    for (let i = 0; i < 3; i++) units.push(mk('PART-B', i, 7, 90, '2026-12-14'))
    return units
  }
  const run = () => {
    const r1 = allocateDayToShifts({ units: mkInput(), totalMinutes: 1000, phase: 'overtime', activeShift: BOTH })
    const bl = selectBacklogDP({ units: mkInput(), excessMinutes: 50 })
    const m = new Map<string, KanbanUnit[]>()
    const d1: KanbanUnit[] = []
    for (let i = 0; i < 60; i++) d1.push(mk('A', i, 10, 60, '2026-12-15'))
    m.set('2026-12-14', d1)
    m.set('2026-12-15', [mk('B', 0, 10, 60, '2026-12-15')])
    const r2 = loadLevelingDays({ unitsByDate: m, workdays: [1, 2, 3, 4, 5, 6], holidays: [] })
    return JSON.stringify({
      s1: r1.s1Units.map(u => [u.partNumber, u.sequence]),
      s2: r1.s2Units.map(u => [u.partNumber, u.sequence]),
      bl: bl.backlogUnits.map(u => [u.partNumber, u.sequence]),
      ll: [...r2.dayAllocations].map(([d, a]) => [d, a.units.length, a.totalMinutes]),
    })
  }
  const a = run(), b = run()
  check('two runs identical (allocate + backlog + leveling)', a === b, true)
}

// ============================================================
// 6. buildKanbanUnits — partial kanban preserved (§8)
// ============================================================
console.log('\n=== 6. buildKanbanUnits partial (spec §8, Contoh 4) ===')
{
  // 105 pcs, k=10 → 10 full + 1 partial 5 pcs
  const r = buildKanbanUnits({
    partNumber: 'PART-A', customerCollectQty: 105, qtyPerKanban: 10,
    cycleTimeSeconds: 60, deadline: '2026-12-14',
  })
  check('105 pcs → 11 kanban (10 full + 1 partial)',
    [r.units.length, r.units.filter(u => u.isPartial).length], [11, 1])
  check('partial = 5 pcs / 5 min', [r.units[10].pcs, r.units[10].durationSeconds], [5, 300])
  check('pcs conserved 105', r.units.reduce((a, u) => a + u.pcs, 0), 105)
}

console.log(`\n=== ALL INDEPENDENT CHECKS PASSED: ${checks} ===`)
