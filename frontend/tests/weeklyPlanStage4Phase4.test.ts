import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  backlogRows,
  partShiftTotals,
  shiftRows,
} from '../src/lib/partShiftView'
import type { DailyAllocation, KanbanUnitView, WeeklyPlanCalculateResponse } from '../src/types'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

type PlanLines = WeeklyPlanCalculateResponse['plan']['lines']

const planLines: PlanLines = [
  {
    id: 'line-a',
    partNumber: '5220AU50',
    model: 'QA-MODEL-A',
    line: 'Assy Line 1',
    customerCollectQty: 2200,
    cycleTimeSeconds: 60,
    masterDataStatus: 'OK',
    days: [{ id: 'a-d1', collectDate: '2026-12-14', customerCollectQty: 2200 }],
  },
  {
    id: 'line-b',
    partNumber: '5220BA42',
    model: 'QA-MODEL-B',
    line: 'Assy Line 2',
    customerCollectQty: 300,
    cycleTimeSeconds: null,
    masterDataStatus: 'MASTER_DATA_MISSING',
    days: [{ id: 'b-d1', collectDate: '2026-12-14', customerCollectQty: 300 }],
  },
]

function unit(partNumber: string, sequence: number, pcs: number, isPartial = false): KanbanUnitView {
  return { partNumber, sequence, pcs, durationMinutes: pcs, isPartial }
}

function allocation(
  collectDate: string,
  productionDate: string,
  overrides: Partial<DailyAllocation> = {},
): DailyAllocation {
  return {
    collectDate,
    productionDate,
    totalMinutes: 0,
    overloadMinutes: 0,
    allocationStatus: 'OK',
    warnings: [],
    masterDataIssues: [],
    targetShift: 1,
    normalMinutes: 0,
    overtimeMinutes: 0,
    normalSpareMinutes: 0,
    overtimeSpareMinutes: 0,
    totalSpareMinutes: 0,
    s1Units: [],
    s2Units: [],
    backlogUnits: [],
    partShiftAllocations: [],
    lines: [],
    ...overrides,
  }
}

// Day 1: part A only on shift 1, part B only on shift 2, part C on both.
// Backend emits both shift entries per part even when one shift is empty.
const day1 = allocation('2026-12-14', '2026-12-13', {
  s1Units: [unit('5220AU50', 1, 20), unit('5220AU50', 2, 20), unit('75110B000P', 3, 20)],
  s2Units: [unit('5220BA42', 4, 5), unit('75110B000P', 5, 20, true)],
  backlogUnits: [unit('5220BA42', 6, 3, true)],
  partShiftAllocations: [
    { partNumber: '5220AU50', shift: 1, totalPcs: 40, totalMinutes: 40, normalMinutes: 40, overtimeMinutes: 0 },
    { partNumber: '5220AU50', shift: 2, totalPcs: 0, totalMinutes: 0, normalMinutes: 0, overtimeMinutes: 0 },
    { partNumber: '5220BA42', shift: 1, totalPcs: 0, totalMinutes: 0, normalMinutes: 0, overtimeMinutes: 0 },
    { partNumber: '5220BA42', shift: 2, totalPcs: 5, totalMinutes: 5, normalMinutes: 5, overtimeMinutes: 0 },
    { partNumber: '75110B000P', shift: 1, totalPcs: 20, totalMinutes: 20, normalMinutes: 20, overtimeMinutes: 0 },
    { partNumber: '75110B000P', shift: 2, totalPcs: 20, totalMinutes: 20, normalMinutes: 15, overtimeMinutes: 5 },
  ],
  lines: [
    { lineId: 'line-b', partNumber: '5220BA42', plannedQtyPcs: 5, totalMinutes: 8, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 0, s2Pcs: 5, backlogPcs: 3, qtyPerKanban: 5, fullKanbanCount: 1, partialKanbanCount: 0, packagingBacklogPcs: 0 },
  ],
})

const day2 = allocation('2026-12-15', '2026-12-14', {
  s1Units: [unit('5220AU50', 7, 20)],
  s2Units: [],
  partShiftAllocations: [
    { partNumber: '5220AU50', shift: 1, totalPcs: 20, totalMinutes: 20, normalMinutes: 20, overtimeMinutes: 0 },
    { partNumber: '5220AU50', shift: 2, totalPcs: 0, totalMinutes: 0, normalMinutes: 0, overtimeMinutes: 0 },
  ],
})

  test('part with shift 1 only renders one shift row', () => {
  const rows = shiftRows(day1, planLines).filter((row) => row.partNumber === '5220AU50')
  assert.deepEqual(rows.map((row) => row.shift), [1])
  assert.equal(rows[0].pcs, 40)
    assert.equal(rows[0].unitCount, 2)
  })

  test('cycle time rows use the matching value from the calculation allocation', () => {
    const calculatedDay = allocation('2026-12-14', '2026-12-14', {
      s1Units: [unit('5220BA42', 1, 234)],
      backlogUnits: [unit('75110B000P', 2, 163)],
      partShiftAllocations: [
        { partNumber: '5220BA42', shift: 1, totalPcs: 234, totalMinutes: 241.8, normalMinutes: 241.8, overtimeMinutes: 0 },
      ],
      lines: [
        { lineId: 'line-b', partNumber: '5220BA42', plannedQtyPcs: 234, totalMinutes: 241.8, cycleTimeSeconds: 62, masterDataStatus: 'OK', s1Pcs: 234, s2Pcs: 0, backlogPcs: 0 },
        { lineId: 'line-c', partNumber: '75110B000P', plannedQtyPcs: 0, totalMinutes: 184.0666666667, cycleTimeSeconds: 68, masterDataStatus: 'OK', s1Pcs: 0, s2Pcs: 0, backlogPcs: 163 },
      ],
    })
    const calculatedLines: PlanLines = planLines.map((line) => ({
      ...line,
      cycleTimeSeconds: line.partNumber === '5220BA42' ? 57 : line.cycleTimeSeconds,
    }))

    assert.equal(shiftRows(calculatedDay, calculatedLines)[0].cycleTimeSeconds, 62)
    assert.equal(backlogRows(calculatedDay, calculatedLines)[0].cycleTimeSeconds, 68)
  })

test('part with shift 2 only renders one shift row', () => {
  const rows = shiftRows(day1, planLines).filter((row) => row.partNumber === '5220BA42')
  assert.deepEqual(rows.map((row) => row.shift), [2])
  assert.equal(rows[0].pcs, 5)
})

test('part allocated on both shifts renders two rows', () => {
  const rows = shiftRows(day1, planLines).filter((row) => row.partNumber === '75110B000P')
  assert.deepEqual(rows.map((row) => row.shift), [1, 2])
  assert.equal(rows[0].lineName, null)
})

test('partial kanban is counted as one unit and flagged', () => {
  const rows = shiftRows(day1, planLines)
  const partial = rows.find((row) => row.partNumber === '75110B000P' && row.shift === 2)
  assert.ok(partial)
  assert.equal(partial.unitCount, 1)
  assert.equal(partial.partialCount, 1)
  assert.equal(partial.pcs, 20)
})

test('backlog stays separate from shift allocation', () => {
  const shifts = shiftRows(day1, planLines)
  assert.equal(shifts.some((row) => row.partNumber === '5220BA42' && row.shift === 1), false)
  const backlog = backlogRows(day1, planLines)
  assert.equal(backlog.length, 1)
  assert.equal(backlog[0].partNumber, '5220BA42')
  assert.equal(backlog[0].pcs, 3)
  assert.equal(backlog[0].partialCount, 1)
})

test('several part numbers on one day are sorted by part then shift', () => {
  const rows = shiftRows(day1, planLines)
  assert.deepEqual(
    rows.map((row) => `${row.partNumber}#${row.shift}`),
    ['5220AU50#1', '5220BA42#2', '75110B000P#1', '75110B000P#2'],
  )
})

test('several production dates keep their own dates', () => {
  const dayOne = shiftRows(day1, planLines)
  const dayTwo = shiftRows(day2, planLines)
  assert.equal(dayOne.every((row) => row.productionDate === '2026-12-13' && row.collectDate === '2026-12-14'), true)
  assert.equal(dayTwo.every((row) => row.productionDate === '2026-12-14' && row.collectDate === '2026-12-15'), true)
})

test('empty allocation and unknown part number degrade without fake values', () => {
  const empty = allocation('2026-12-16', '2026-12-15')
  assert.deepEqual(shiftRows(empty, planLines), [])
  assert.deepEqual(backlogRows(empty, planLines), [])
  const rows = shiftRows(day1, planLines)
  const unknown = rows.find((row) => row.partNumber === '75110B000P')
  assert.ok(unknown)
  assert.equal(unknown.lineName, null)
  assert.equal(unknown.masterDataStatus, null)
})

test('summary totals come from backend units and pcs', () => {
  const totals = partShiftTotals([day1, day2])
  assert.equal(totals.s1Pcs, 80)
  assert.equal(totals.s2Pcs, 25)
  assert.equal(totals.backlogPcs, 3)
  assert.equal(totals.partialUnits, 2)
})

test('shift tab shows compact cards and a separate unallocated table only when needed', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const cards = read('../src/pages/production/WeeklyPlanShiftCards.tsx')
  for (const label of [
    'Part Number',
    'Pcs',
    'Kanban',
    'Total jam',
  ]) {
    assert.ok(cards.includes(`>${label}</th>`), `shift card label missing: ${label}`)
  }
  assert.ok(page.includes("visibleTab === 'part'"), 'shift cards must remain on the allocation tab')
  assert.ok(page.includes('totals.backlogPcs > 0'), 'unallocated table must stay hidden at zero')
  assert.ok(page.includes('<h2>Belum teralokasi</h2>'), 'positive backlog must stay separate from allocation')
  assert.ok(/belum teralokasi tidak masuk\s+antrean produksi/.test(page), 'backlog must stay outside the production queue')
  assert.ok(page.includes('/settings/production-calendar'), 'calendar issue must link to its settings')
  assert.ok(!page.includes('Izinkan partial box'), 'unsupported partial option must stay hidden')
  assert.ok(page.includes('Menghitung alokasi per shift'), 'loading state missing')
  assert.ok(cards.includes('Tidak ada alokasi di shift ini'), 'empty state missing')
  assert.ok(cards.includes('Belum dihitung'), 'not-calculated state missing')
  assert.ok(cards.includes('table-wrap'))
  assert.ok(cards.includes('data-table'))
})
