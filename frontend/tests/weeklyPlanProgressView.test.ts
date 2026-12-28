import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  findProgressRow,
  formatProgressPercent,
  formatProgressSummaryText,
  getProgressDates,
  groupProgressRowsByDate,
  type WeeklyPlanProgressResponse,
  type WeeklyPlanProgressRow,
} from '../src/lib/weeklyPlanProgressView'

const rows: WeeklyPlanProgressRow[] = [
  {
    line: 'Robot G',
    partNumber: 'PN-2',
    model: 'M2',
    productionDate: '2026-12-22',
    targetShift: 2,
    plannedUnits: 4,
    printedUnits: 1,
    remainingUnits: 3,
    cancelledUnits: 1,
    cancelableUnits: 2,
    percent: 25,
    queueItems: [],
  },
  {
    line: 'Robot G',
    partNumber: 'PN-1',
    model: 'M1',
    productionDate: '2026-12-21',
    targetShift: 1,
    plannedUnits: 2,
    printedUnits: 2,
    remainingUnits: 0,
    cancelledUnits: 0,
    cancelableUnits: 0,
    percent: 100,
    queueItems: [],
  },
  {
    line: 'Assy A',
    partNumber: 'PN-1',
    model: 'M1',
    productionDate: '2026-12-22',
    targetShift: 1,
    plannedUnits: 0,
    printedUnits: 0,
    remainingUnits: 0,
    cancelledUnits: 0,
    cancelableUnits: 0,
    percent: null,
    queueItems: [],
  },
]

const shiftCards = readFileSync(new URL('../src/pages/production/WeeklyPlanShiftCards.tsx', import.meta.url), 'utf8')
const detail = readFileSync(new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url), 'utf8')

describe('Weekly plan progress view', () => {
  test('groups rows by production date and sorts unique dates', () => {
    const grouped = groupProgressRowsByDate(rows)
    assert.deepEqual(Object.keys(grouped).sort(), ['2026-12-21', '2026-12-22'])
    assert.equal(grouped['2026-12-22'].length, 2)
    assert.deepEqual(getProgressDates(rows), ['2026-12-21', '2026-12-22'])
  })

  test('looks up a row by date, shift, line, and part number', () => {
    const match = findProgressRow(rows, '2026-12-22', 2, 'Robot G', 'PN-2')
    assert.equal(match?.plannedUnits, 4)
    assert.equal(match?.percent, 25)
    assert.equal(findProgressRow(rows, '2026-12-22', 1, 'Robot G', 'PN-2'), undefined)
    assert.equal(findProgressRow(rows, '2026-12-21', 1, 'Robot G', 'PN-1')?.percent, 100)
  })

  test('formats percent and kanban printed summary', () => {
    assert.equal(formatProgressPercent(null), '—')
    assert.equal(formatProgressPercent(25), '25%')
    assert.equal(formatProgressSummaryText(rows[0]), '1 / 4 Kanban tercetak (25%)')
    assert.equal(formatProgressSummaryText(rows[2]), '0 / 0 Kanban')
  })

  test('loads progress from the plan-scoped progress endpoint', async () => {
    const originalFetch = globalThis.fetch
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    const response: WeeklyPlanProgressResponse = {
      planId: 'plan-1',
      released: true,
      generatedAt: '2026-12-24T00:00:00.000Z',
      totals: {
        plannedUnits: 4,
        printedUnits: 1,
        remainingUnits: 3,
        cancelledUnits: 0,
        cancelableUnits: 3,
        percent: 25,
      },
      shifts: {
        '1': { plannedUnits: 0, printedUnits: 0, remainingUnits: 0, cancelledUnits: 0, cancelableUnits: 0, percent: null },
        '2': { plannedUnits: 4, printedUnits: 1, remainingUnits: 3, cancelledUnits: 0, cancelableUnits: 3, percent: 25 },
      },
      rows: [],
    }
    let requestedUrl = ''
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => null, removeItem: () => undefined, setItem: () => undefined },
    })
    globalThis.fetch = async (input) => {
      requestedUrl = String(input)
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    try {
      const { getWeeklyPlanProgress } = await import('../src/lib/weeklyPlanApi')
      assert.equal(typeof getWeeklyPlanProgress, 'function')
      assert.deepEqual(await getWeeklyPlanProgress('plan-1'), response)
      assert.equal(requestedUrl, '/api/weekly-plan/plan-1/progress')
    } finally {
      globalThis.fetch = originalFetch
      if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
      else Object.defineProperty(globalThis, 'localStorage', originalStorage)
    }
  })

  test('shift cards render printed kanban progress, percent, remaining, and unreleased info', () => {
    assert.match(shiftCards, /progress\?: WeeklyPlanProgressResponse/)
    assert.match(shiftCards, /Kanban tercetak/)
    assert.match(shiftCards, /Belum dirilis — progress Kanban belum tersedia\./)
    assert.match(shiftCards, /findProgressRow/)
    assert.match(shiftCards, /formatProgressPercent/)
    assert.match(shiftCards, /remainingUnits/)
  })

  test('detail page loads progress from API with summary and refresh control', () => {
    assert.match(detail, /getWeeklyPlanProgress/)
    assert.match(detail, /Progress Kanban Tercetak/)
    assert.match(detail, /Muat ulang progress/)
    assert.match(detail, /Basis: Kanban tercetak pada antrean rilis, bukan status produksi selesai atau stok\./)
    assert.match(detail, /progress=\{progress \?\? undefined\}/)
  })
})
