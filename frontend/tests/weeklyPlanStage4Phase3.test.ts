import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  dailyGroupTotals,
  planDayDemand,
} from '../src/lib/dailyAllocationView'
import type { DailyAllocation, WeeklyPlanCalculateResponse } from '../src/types'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

type PlanLines = WeeklyPlanCalculateResponse['plan']['lines']

const dates = ['2026-12-14', '2026-12-15', '2026-12-16']

// Two plan lines, three collect dates. Line 2 has no allocation on the
// third date, so it must still render as a row of zeros.
const planLines: PlanLines = [
  {
    id: 'line-1',
    partNumber: '5220AU50',
    model: 'QA-MODEL-A',
    line: 'Assy Line 1',
    customerCollectQty: 2200,
    cycleTimeSeconds: 60,
    masterDataStatus: 'OK',
    days: [
      { id: 'l1-d1', collectDate: '2026-12-14', customerCollectQty: 100 },
      { id: 'l1-d2', collectDate: '2026-12-15', customerCollectQty: 100 },
      { id: 'l1-d3', collectDate: '2026-12-16', customerCollectQty: 1800 },
    ],
  },
  {
    id: 'line-2',
    partNumber: '5220BA42',
    model: 'QA-MODEL-B',
    line: 'Assy Line 2',
    customerCollectQty: 300,
    cycleTimeSeconds: null,
    masterDataStatus: 'MASTER_DATA_MISSING',
    days: [
      { id: 'l2-d1', collectDate: '2026-12-14', customerCollectQty: 60 },
      { id: 'l2-d2', collectDate: '2026-12-15', customerCollectQty: 60 },
      { id: 'l2-d3', collectDate: '2026-12-16', customerCollectQty: 0 },
    ],
  },
]

function allocation(
  collectDate: string,
  productionDate: string,
  lines: DailyAllocation['lines'],
  overrides: Partial<DailyAllocation> = {},
): DailyAllocation {
  return {
    collectDate,
    productionDate,
    totalMinutes: lines.reduce((sum, line) => sum + line.totalMinutes, 0),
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
    lines,
    ...overrides,
  }
}

const allocations: DailyAllocation[] = [
  allocation('2026-12-14', '2026-12-13', [
    { lineId: 'line-1', partNumber: '5220AU50', plannedQtyPcs: 100, totalMinutes: 100, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 100, s2Pcs: 0, backlogPcs: 0 },
    { lineId: 'line-2', partNumber: '5220BA42', plannedQtyPcs: 60, totalMinutes: 0, cycleTimeSeconds: null, masterDataStatus: 'MASTER_DATA_MISSING', s1Pcs: 60, s2Pcs: 0, backlogPcs: 0 },
  ], { totalSpareMinutes: 580, normalSpareMinutes: 580, normalMinutes: 160 }),
  allocation('2026-12-15', '2026-12-14', [
    { lineId: 'line-1', partNumber: '5220AU50', plannedQtyPcs: 100, totalMinutes: 100, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 100, s2Pcs: 0, backlogPcs: 0 },
    { lineId: 'line-2', partNumber: '5220BA42', plannedQtyPcs: 60, totalMinutes: 0, cycleTimeSeconds: null, masterDataStatus: 'MASTER_DATA_MISSING', s1Pcs: 60, s2Pcs: 0, backlogPcs: 0 },
  ], { totalSpareMinutes: 580, normalSpareMinutes: 580, normalMinutes: 160 }),
  allocation('2026-12-16', '2026-12-15', [
    { lineId: 'line-1', partNumber: '5220AU50', plannedQtyPcs: 1250, totalMinutes: 1250, cycleTimeSeconds: 60, masterDataStatus: 'OK', s1Pcs: 680, s2Pcs: 570, backlogPcs: 550 },
    { lineId: 'line-2', partNumber: '5220BA42', plannedQtyPcs: 0, totalMinutes: 0, cycleTimeSeconds: null, masterDataStatus: 'MASTER_DATA_MISSING', s1Pcs: 0, s2Pcs: 0, backlogPcs: 0 },
  ], {
    allocationStatus: 'OVERLOAD',
    overloadMinutes: 550,
    normalMinutes: 680,
    overtimeMinutes: 570,
    totalSpareMinutes: 0,
    warnings: ['Demand melebihi kapasitas; sebagian masuk backlog.'],
    masterDataIssues: ['CYCLE_TIME_MISSING:5220BA42'],
  }),
]

test('dailyGroupTotals sums several dates and lines from the backend response', () => {
  const totals = allocations.map((item) => dailyGroupTotals(item, planLines))

  assert.deepEqual(totals.map((t) => t.demandPcs), [160, 160, 1800])
  assert.deepEqual(totals.map((t) => t.plannedPcs), [160, 160, 1250])
  assert.deepEqual(totals.map((t) => t.backlogPcs), [0, 0, 550])
  assert.deepEqual(totals.map((t) => t.s1Pcs), [160, 160, 680])
  assert.deepEqual(totals.map((t) => t.s2Pcs), [0, 0, 570])
})

test('plannedQtyPcs equals s1Pcs + s2Pcs for every line', () => {
  for (const item of allocations) {
    for (const line of item.lines) {
      assert.equal(line.plannedQtyPcs, line.s1Pcs + line.s2Pcs, `${line.partNumber} ${item.collectDate}`)
    }
  }
})

test('daily demand equals allocated plus backlog, including overload day', () => {
  for (const item of allocations) {
    const totals = dailyGroupTotals(item, planLines)
    assert.equal(totals.plannedPcs + totals.backlogPcs, totals.demandPcs, item.collectDate)
    assert.equal(totals.invariantDaily, true)
    assert.equal(totals.invariantPlanned, true)
  }
})

test('line without allocation stays in the group with zeros', () => {
  const overloadDay = allocations[2]
  assert.equal(overloadDay.lines.length, 2)
  const zeroLine = overloadDay.lines.find((line) => line.lineId === 'line-2')
  assert.ok(zeroLine)
  assert.equal(zeroLine.plannedQtyPcs, 0)
  assert.equal(zeroLine.s1Pcs, 0)
  assert.equal(zeroLine.s2Pcs, 0)
  assert.equal(zeroLine.backlogPcs, 0)
})

test('daily demand comes from plan days, not the weekly total', () => {
  assert.equal(planDayDemand(planLines, 'line-1', '2026-12-16'), 1800)
  assert.equal(planDayDemand(planLines, 'line-1', '2026-12-16T00:00:00.000Z'), 1800)
  assert.equal(planDayDemand(planLines, 'line-1', '2026-12-30'), 0)
  assert.notEqual(planDayDemand(planLines, 'line-1', '2026-12-16'), planLines[0].customerCollectQty)
})

test('backlog pcs and spare minutes stay separate columns', () => {
  const overloadDay = allocations[2]
  const totals = dailyGroupTotals(overloadDay, planLines)
  assert.equal(totals.backlogPcs, 550)
  assert.notEqual(overloadDay.totalSpareMinutes, totals.backlogPcs)
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  for (const label of ['Backlog (pcs)', 'Spare normal (menit)', 'Spare overtime (menit)', 'Total spare (menit)']) {
    assert.ok(page.includes(label), `column label missing: ${label}`)
  }
})

test('production date and collect date render as separate fields', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('alloc.productionDate'))
  assert.ok(page.includes('alloc.collectDate'))
  assert.equal(allocations[0].productionDate, '2026-12-13')
  assert.notEqual(allocations[0].productionDate, allocations[0].collectDate)
})

test('daily tab renders every required column and unit', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  for (const label of [
    'Tanggal produksi',
    'Tanggal collect',
    'Part number',
    'Demand harian (pcs)',
    'Planned (pcs)',
    'Shift 1 (pcs)',
    'Shift 2 (pcs)',
    'Total menit line',
    'Normal (menit)',
    'Overtime (menit)',
  ]) {
    assert.ok(page.includes(label), `daily tab label missing: ${label}`)
  }
  assert.ok(page.includes('alloc.lines.map'), 'zero-value lines must still render')
  assert.ok(page.includes('alloc.warnings'), 'backend warnings must render')
  assert.ok(page.includes('alloc.masterDataIssues'), 'backend master data issues must render')
})

test('daily tab has loading, empty, and error states', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('Menghitung alokasi harian'), 'loading state missing')
  assert.ok(page.includes('Belum dihitung'), 'empty state before calculation missing')
  assert.ok(page.includes('Tidak ada alokasi harian'), 'empty state without days missing')
  assert.ok(page.includes('error && <Callout'), 'error state missing')
  assert.ok(page.includes('calculating && !result'), 'calculating branch missing')
})

test('daily table stays scrollable on small screens and right-aligns numbers', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('table-wrap'))
  assert.ok(page.includes('data-table'))
  assert.ok(page.includes('className="num"'))
})
