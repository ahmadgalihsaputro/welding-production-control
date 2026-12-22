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

test('daily demand, planned, backlog computed per day', () => {
  for (const item of allocations) {
    const totals = dailyGroupTotals(item, planLines)
    // New algorithm: overproduction allowed, so planned + backlog can exceed demand
    // Shortfall is topped up to Shift 1 on last workday so planned >= demand
    assert.ok(totals.plannedPcs >= totals.demandPcs - totals.backlogPcs, item.collectDate)
    assert.equal(totals.plannedPcs, totals.s1Pcs + totals.s2Pcs, item.collectDate)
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

test('backlog pcs and spare hours stay separate columns', () => {
  const overloadDay = allocations[2]
  const totals = dailyGroupTotals(overloadDay, planLines)
  assert.equal(totals.backlogPcs, 550)
  assert.notEqual(overloadDay.totalSpareMinutes, totals.backlogPcs)
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('totals.backlogPcs > 0'), 'backlog must appear only when positive')
  assert.ok(page.includes('label="Spare (jam)"'), 'spare time must keep hour units')
})

test('production date and collect date render as separate fields', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('alloc.productionDate'))
  assert.ok(page.includes('alloc.collectDate'))
  assert.equal(allocations[0].productionDate, '2026-12-13')
  assert.notEqual(allocations[0].productionDate, allocations[0].collectDate)
})

test('shift cards render compact allocation columns and line subtotals', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const cards = read('../src/pages/production/WeeklyPlanShiftCards.tsx')
  for (const label of [
    'Part Number',
    'Pcs',
    'Kanban',
    'Total jam',
  ]) {
    assert.ok(cards.includes(`>${label}</th>`), `shift card column missing: ${label}`)
  }
  assert.ok(cards.includes('Subtotal line'), 'line subtotals must render')
  assert.ok(cards.includes('view.groupsByShift[shift][activeDate]'), 'cards must use selected shift and date')
  assert.ok(
    page.includes('buildWeeklyShiftView(activePlanLines, released ? null : result)'),
    'detail must use the preview only before release',
  )
  const readiness = read('../src/lib/approvalReleaseView.ts')
  assert.ok(page.includes('summarizeWeeklyPlanReadiness'), 'readiness summary must render')
  assert.ok(readiness.includes('allocation.masterDataIssues'), 'backend master data issues must reach the summary')
})

test('shift tab retains loading, empty, and page-level error states', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const cards = read('../src/pages/production/WeeklyPlanShiftCards.tsx')
  assert.ok(page.includes('Menghitung alokasi per shift'), 'loading state missing')
  assert.ok(cards.includes('Belum dihitung'), 'empty state before calculation missing')
  assert.ok(cards.includes('Belum ada tanggal alokasi'), 'empty state without dates missing')
  assert.ok(cards.includes('Tidak ada alokasi di shift ini'), 'empty state without shift allocations missing')
  assert.ok(page.includes('error && <Callout'), 'error state missing')
  assert.ok(page.includes('calculating && !result'), 'calculating branch missing')
})

test('shift table stays scrollable and cards stack on small screens', () => {
  const cards = read('../src/pages/production/WeeklyPlanShiftCards.tsx')
  const styles = read('../src/styles/pages.css')
  assert.ok(cards.includes('className="table-wrap weekly-plan-shift-table-wrap"'))
  assert.ok(cards.includes('className="data-table weekly-plan-shift-table"'))
  assert.ok(styles.includes('min-width: 480px'))
  assert.ok(styles.includes('font-variant-numeric: tabular-nums'))
  assert.ok(styles.includes('.weekly-plan-shift-grid { grid-template-columns: minmax(0, 1fr); }'))
})
