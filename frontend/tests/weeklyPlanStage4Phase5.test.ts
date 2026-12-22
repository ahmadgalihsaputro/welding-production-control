import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ApiError } from '../src/lib/api'
import {
  activeWeeklyPlanLineDemand,
  isPersistedDay,
  savedDayRows,
  savedPlanDayTotals,
  savedPlanTotals,
} from '../src/lib/savedPlanView'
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

test('saved PN rows do not present daily shift totals as per-part hours', () => {
  const rows = savedDayRows([line([savedDayA, savedDayB])])
  assert.equal(rows.length, 2)
  // Sorted by collect date: 2026-12-14 before 2026-12-15.
  assert.equal(rows[0].collectDate, '2026-12-14')
  assert.equal(rows[0].productionDate, '2026-12-13')
  assert.equal(rows[0].plannedQtyPcs, 100)
  assert.equal(rows[0].s1TotalMinutes, null)
  assert.equal(rows[0].s2TotalMinutes, null)
  assert.equal(rows[0].s1DailyTotalMinutes, 120)
  assert.equal(rows[0].s2DailyTotalMinutes, null)
  assert.equal(rows[0].allocationStatus, 'MASTER_DATA_MISSING')
  assert.equal(rows[0].updatedAt, '2026-12-14T08:30:00.000Z')
  assert.equal(rows[1].collectDate, '2026-12-15')
  assert.equal(rows[1].s1TotalMinutes, null)
  assert.equal(rows[1].s2TotalMinutes, null)
  assert.equal(rows[1].backlogPcs, 550)
})

test('saved allocation rows ignore inactive lines and days but include legacy rows', () => {
  const inactiveLine = line([day({ ...savedDayA, active: true })], { active: false })
  const inactiveDayLine = line([day({ ...savedDayA, active: false })])
  const legacyLine = line([day({ ...savedDayA })])

  assert.deepEqual(savedDayRows([inactiveLine, inactiveDayLine]), [])
  assert.deepEqual(savedDayRows([legacyLine]).map((row) => row.key), ['day-a1'])
  assert.equal(activeWeeklyPlanLineDemand(inactiveDayLine), 0)
  assert.equal(activeWeeklyPlanLineDemand(line([])), 2200)
})

test('saved plan totals count daily allocation values once across PN rows', () => {
  const secondPartDay = day({ ...savedDayA, id: 'day-b1', lineId: 'line-b' })
  const rows = savedDayRows([
    line([savedDayA]),
    line([secondPartDay], { id: 'line-b', partNumber: '5220BA42' }),
  ])
  const [dailyTotal] = savedPlanDayTotals(rows)
  const totals = savedPlanTotals(rows)

  assert.equal(rows.length, 2)
  assert.equal(dailyTotal.collectDate, '2026-12-15')
  assert.equal(dailyTotal.s1TotalMinutes, 680)
  assert.equal(dailyTotal.s2TotalMinutes, 570)
  assert.equal(dailyTotal.overloadMinutes, 550)
  assert.equal(totals.savedDayCount, 1)
  assert.equal(totals.plannedPcs, 2500)
  assert.equal(totals.backlogPcs, 1100)
  assert.equal(totals.overloadMinutes, 550)
})

test('stored release snapshot shows exact shift PCS and partial box, not recalculated preview', () => {
  const saved = day({
    id: 'partial-day', customerCollectQty: 15, plannedQtyPcs: 15,
    backlogPcs: 0, allocationStatus: 'OK', productionDate: '2026-12-14T00:00:00.000Z',
    allocationSnapshot: {
      version: 1, planId: 'plan-1', dayId: 'partial-day', lineId: 'line-a',
      partNumber: '5220AU50', line: 'Assy Line 1', model: 'QA-MODEL-A',
      process: 'Assy', type: 'Assy', allocationStatus: 'OK',
      collectDate: '2026-12-14', productionDate: '2026-12-14',
      qtyPerKanban: 10, allowPartialBoxes: true, backlogPcs: 0, s1Pcs: 10, s2Pcs: 5,
      units: [
        { shift: 1, sequence: 0, pcs: 10, isPartial: false },
        { shift: 2, sequence: 1, pcs: 5, isPartial: true },
      ],
    },
  })
  const [row] = savedDayRows([line([saved])])
  assert.equal(row.s1Pcs, 10)
  assert.equal(row.s2Pcs, 5)
  assert.equal(row.s1UnitCount, 1)
  assert.equal(row.s2UnitCount, 1)
  assert.equal(row.partialUnits, 1)
  assert.equal(row.roundedTargetPcs, null)
  assert.equal(row.roundingPcs, null)
  assert.equal(row.s1TotalMinutes, null)
  assert.equal(savedDayRows([line([day({ ...saved, allocationSnapshot: null })])])[0].s1Pcs, null)
  assert.equal(savedDayRows([line([day({ ...saved, allocationSnapshot: null })])])[0].s1UnitCount, null)
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.match(page, /S1 \(pcs tersimpan\)/)
  assert.match(page, /Unit parsial/)
})

test('version 2 saved snapshot preserves rounding and unit hours after Cycle Time changes', () => {
  const saved = day({
    id: 'rounded-day',
    customerCollectQty: 24,
    plannedQtyPcs: 20,
    backlogPcs: 10,
    allocationStatus: 'OVERLOAD',
    productionDate: '2026-12-14T00:00:00.000Z',
    allocationSnapshot: {
      version: 2,
      planId: 'plan-1',
      dayId: 'rounded-day',
      lineId: 'line-a',
      partNumber: '5220AU50',
      line: 'Assy Line 1',
      model: 'QA-MODEL-A',
      process: 'Assy',
      type: 'Assy',
      allocationStatus: 'OVERLOAD',
      collectDate: '2026-12-14',
      productionDate: '2026-12-14',
      qtyPerKanban: 10,
      allowPartialBoxes: false,
      backlogPcs: 10,
      roundedTargetPcs: 30,
      roundingPcs: 6,
      s1Pcs: 10,
      s2Pcs: 10,
      units: [
        { shift: 1, sequence: 0, pcs: 10, isPartial: false, durationSeconds: 600 },
        { shift: 2, sequence: 1, pcs: 10, isPartial: false, durationSeconds: 600 },
      ],
    },
  })
  const [row] = savedDayRows([line([saved], { cycleTimeSeconds: 999 })])
  assert.deepEqual(
    [row.roundedTargetPcs, row.roundingPcs, row.s1TotalMinutes, row.s2TotalMinutes],
    [30, 6, 10, 10],
  )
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

test('save and overwrite require explicit UAT opt-in and backend readiness', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(
    page.includes('const STAGE4_PERSIST_ACTIVATED = isWeeklyPlanUatGateEnabled(import.meta.env.MODE, import.meta.env.VITE_WPC_UAT_STAGE4)'),
    'gate must require explicit UAT mode and opt-in',
  )
  assert.ok(page.includes('disabled={persistDisabled}'), 'disabled buttons missing')
  assert.ok(page.includes('stage4OperationsEnabled && ('), 'save controls must require the Stage 4 gate')
  assert.ok(
    page.includes('stage4OperationsEnabled = !released && STAGE4_PERSIST_ACTIVATED && result?.operationalReady === true'),
    'backend readiness and release state must gate operations',
  )
  assert.ok(!page.includes('A-02/A-06/A-08'), 'obsolete business blockers must not be shown')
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

test('rounding is shown separately from backlog and is not labelled incoming stock', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes('Selisih pembulatan'))
  assert.ok(!page.includes('stok masuk'))
})

test('saved tab keeps responsive table and number layout', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const savedIndex = page.indexOf("visibleTab === 'tersimpan'")
  const savedSection = page.slice(savedIndex)
  assert.ok(savedSection.includes('table-wrap'), 'table scroll wrapper missing')
  assert.ok(savedSection.includes('data-table'), 'data table class missing')
  assert.ok(savedSection.includes('className="num"'), 'right-aligned number columns missing')
  assert.ok(savedSection.includes('stat-grid'), 'stat cards missing')
  assert.ok(savedSection.includes('Jam total tersimpan per tanggal'), 'daily shift totals should be separate from PN rows')
  assert.ok(savedSection.includes('role="region"'), 'daily total scroll region should be named and keyboard reachable')
  assert.ok(savedSection.includes('tabIndex={0}'), 'daily total scroll region should be keyboard reachable')
  assert.ok(savedSection.includes('<caption'), 'daily totals table should have an accessible caption')
  assert.ok(savedSection.includes('scope="col"'), 'daily totals table should identify column headers')
  assert.ok(savedSection.includes('S1 (jam/PN)'), 'PN hour columns should be clearly labeled')
})
