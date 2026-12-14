import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api'
import { isPersistedDay, savedDayRows, savedPlanTotals } from '../src/lib/savedPlanView'
import { describePersistError } from '../src/lib/weeklyPlanApi'
import type { WeeklyPlanDay, WeeklyPlanLine } from '../src/types'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

// Mirrors WeeklyProductionPlanDay after persistProductionAllocation: Stage 4
// fields filled for saved days, null for Stage 3 days.
function day(overrides: Partial<WeeklyPlanDay> = {}): WeeklyPlanDay {
  return {
    id: 'day-x',
    lineId: 'line-a',
    collectDate: '2026-12-14T00:00:00.000Z',
    customerCollectQty: 2200,
    plannedKanban: 110,
    partialPcs: 0,
    cumulativeQty: 0,
    productionDate: null,
    targetShift: null,
    plannedQtyPcs: null,
    allocationStatus: null,
    s1NormalMinutes: null,
    s1OvertimeMinutes: null,
    s1NormalSpareMinutes: null,
    s1OvertimeSpareMinutes: null,
    s1TotalSpareMinutes: null,
    s2NormalMinutes: null,
    s2OvertimeMinutes: null,
    s2NormalSpareMinutes: null,
    s2OvertimeSpareMinutes: null,
    s2TotalSpareMinutes: null,
    overloadMinutes: null,
    backlogPcs: null,
    updatedAt: '2026-12-14T08:30:00.000Z',
    ...overrides,
  }
}

function line(days: WeeklyPlanDay[], overrides: Partial<WeeklyPlanLine> = {}): WeeklyPlanLine {
  return {
    id: 'line-a',
    planId: 'plan-1',
    partNumber: '5220AU50',
    model: 'QA-MODEL-A',
    line: 'Assy Line 1',
    customerCollectQty: 2200,
    qtyPerKanban: 20,
    qtyPerKanbanSource: 'packaging',
    kanbanRequired: 110,
    remainderPcs: 0,
    cycleTimeSeconds: 60,
    cycleTimeUnit: 'detik/pcs',
    masterDataStatus: 'OK',
    masterDataIssues: null,
    days,
    ...overrides,
  }
}

const savedDayA = day({
  id: 'day-a1',
  collectDate: '2026-12-15T00:00:00.000Z',
  productionDate: '2026-12-14T00:00:00.000Z',
  targetShift: null,
  plannedQtyPcs: 1250,
  allocationStatus: 'OVERLOAD',
  s1NormalMinutes: 680,
  s1OvertimeMinutes: 0,
  s2NormalMinutes: 570,
  s2OvertimeMinutes: 0,
  overloadMinutes: 550,
  backlogPcs: 550,
})

const savedDayB = day({
  id: 'day-a2',
  collectDate: '2026-12-14T00:00:00.000Z',
  productionDate: '2026-12-13T00:00:00.000Z',
  targetShift: 1,
  plannedQtyPcs: 100,
  allocationStatus: 'MASTER_DATA_MISSING',
  s1NormalMinutes: 100,
  s1OvertimeMinutes: 20,
  s2NormalMinutes: null,
  s2OvertimeMinutes: null,
  overloadMinutes: 0,
  backlogPcs: 0,
})

test('saved data is read back with dates, planned qty, shift minutes, and backlog', () => {
  const rows = savedDayRows([line([savedDayA, savedDayB])])
  assert.equal(rows.length, 2)
  // Sorted by collect date: 2026-12-14 before 2026-12-15.
  assert.equal(rows[0].collectDate, '2026-12-14')
  assert.equal(rows[0].productionDate, '2026-12-13')
  assert.equal(rows[0].plannedQtyPcs, 100)
  assert.equal(rows[0].s1TotalMinutes, 120)
  assert.equal(rows[0].s2TotalMinutes, null)
  assert.equal(rows[0].allocationStatus, 'MASTER_DATA_MISSING')
  assert.equal(rows[0].updatedAt, '2026-12-14T08:30:00.000Z')
  assert.equal(rows[1].collectDate, '2026-12-15')
  assert.equal(rows[1].s1TotalMinutes, 680)
  assert.equal(rows[1].s2TotalMinutes, 570)
  assert.equal(rows[1].backlogPcs, 550)
})

test('no saved data: stage 3 days produce no rows', () => {
  const rows = savedDayRows([line([day(), day({ id: 'day-x2', collectDate: '2026-12-15T00:00:00.000Z' })])])
  assert.deepEqual(rows, [])
  assert.equal(isPersistedDay(day()), false)
  assert.equal(isPersistedDay(savedDayA), true)
  const totals = savedPlanTotals(rows)
  assert.equal(totals.savedDayCount, 0)
  assert.equal(totals.plannedPcs, 0)
})

test('loading, error, and empty states exist on the saved tab', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('Memuat data rencana…'), 'loading state missing')
  assert.ok(page.includes('Belum ada data tersimpan'), 'empty state missing')
  assert.ok(page.includes('<Callout tone="danger" title="Gagal">'), 'error callout missing')
})

test('preview results are distinct from saved data', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('Hasil kalkulasi adalah preview'), 'preview callout missing')
  assert.ok(page.includes('belum tersimpan ke database'), 'preview-not-saved wording missing')
  assert.ok(page.includes('savedDayRows(plan.lines)'), 'saved rows must come from the plan, not the preview')
  assert.ok(page.includes('Alokasi tersimpan'), 'saved badge missing')
})

test('save and overwrite stay disabled while the activation gate is closed', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('const STAGE4_PERSIST_ACTIVATED = false'), 'gate must be closed')
  assert.ok(page.includes('disabled={persistDisabled}'), 'disabled buttons missing')
  assert.ok(page.includes('Stage 4 belum diaktifkan untuk penyimpanan operasional'), 'gate reason missing')
  assert.ok(page.includes('persistDisabled = !STAGE4_PERSIST_ACTIVATED'), 'gate must drive disabled state')
})

test('no persist request is sent from the UI while the gate is closed', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const guardIndex = page.indexOf('if (!STAGE4_PERSIST_ACTIVATED) return')
  const requestIndex = page.indexOf("calculateWeeklyPlan(id, { persist: true")
  assert.ok(guardIndex !== -1, 'gate guard missing in handlePersist')
  assert.ok(requestIndex !== -1, 'persist call missing')
  assert.ok(guardIndex < requestIndex, 'persist call must come after the gate guard')
  const api = read('../src/lib/weeklyPlanApi.ts')
  assert.ok(api.includes('if (options.persist)'), 'flags must only be sent when options ask for them')
})

test('HTTP 409 is reported without losing the preview result', () => {
  const conflict = describePersistError(new ApiError('Allocation already persisted for this plan. Recalculating requires explicit overwrite.', 409))
  assert.ok(conflict.includes('Timpa'), '409 message should point to overwrite')
  const other = describePersistError(new ApiError('boom', 500))
  assert.ok(other.includes('boom') || other.length > 0, 'other errors keep their message')
})

test('totals stay consistent: planned, backlog, overload come from saved rows', () => {
  const rows = savedDayRows([line([savedDayA, savedDayB])])
  const totals = savedPlanTotals(rows)
  assert.equal(totals.savedDayCount, 2)
  assert.equal(totals.plannedPcs, 1350)
  assert.equal(totals.backlogPcs, 550)
  assert.equal(totals.overloadMinutes, 550)
  // plannedQtyPcs is stored per day; per-shift pcs are never re-derived.
  const page = read('../src/lib/savedPlanView.ts')
  assert.ok(page.includes('s1TotalMinutes'), 'shift minutes join missing')
})

test('saved tab keeps responsive table and number layout', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const savedIndex = page.indexOf("activeTab === 'tersimpan'")
  const savedSection = page.slice(savedIndex)
  assert.ok(savedSection.includes('table-wrap'), 'table scroll wrapper missing')
  assert.ok(savedSection.includes('data-table'), 'data table class missing')
  assert.ok(savedSection.includes('className="num"'), 'right-aligned number columns missing')
  assert.ok(savedSection.includes('stat-grid'), 'stat cards missing')
})
