import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  buildCancelItemsInput,
  getCancelableIds,
  getShiftCancelItems,
} from '../src/lib/weeklyPlanCancelView'
import type { WeeklyPlanProgressResponse } from '../src/lib/weeklyPlanProgressView'

const detail = readFileSync(
  new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url),
  'utf8',
)
const dialog = readFileSync(
  new URL('../src/components/weekly-plan/CancelWeeklyPlanItemsDialog.tsx', import.meta.url),
  'utf8',
)
const list = readFileSync(
  new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url),
  'utf8',
)
const apiSource = readFileSync(new URL('../src/lib/weeklyPlanApi.ts', import.meta.url), 'utf8')

const progress: WeeklyPlanProgressResponse = {
  planId: 'plan-1',
  released: true,
  generatedAt: '2026-12-24T00:00:00.000Z',
  totals: {
    plannedUnits: 2,
    printedUnits: 0,
    remainingUnits: 2,
    cancelledUnits: 1,
    cancelableUnits: 2,
    percent: 0,
  },
  shifts: {
    '1': { plannedUnits: 2, printedUnits: 0, remainingUnits: 2, cancelledUnits: 1, cancelableUnits: 1, percent: 0 },
    '2': { plannedUnits: 0, printedUnits: 0, remainingUnits: 0, cancelledUnits: 0, cancelableUnits: 1, percent: null },
  },
  rows: [
    {
      line: 'Robot G',
      partNumber: 'PN-1',
      model: 'M1',
      productionDate: '2026-12-22',
      targetShift: 1,
      plannedUnits: 2,
      printedUnits: 0,
      remainingUnits: 2,
      cancelledUnits: 1,
      cancelableUnits: 1,
      percent: 0,
      queueItems: [
        { id: 'q2', no: 2, kanban: 'K-2', taken: 10, printedQty: 0, printedKanbans: 0, printStatus: 'pending', status: 'waiting', archived: false, cancelable: false, cancelBlockReason: 'Antrean sedang dicetak.' },
        { id: 'q1', no: 1, kanban: 'K-1', taken: 10, printedQty: 0, printedKanbans: 0, printStatus: 'pending', status: 'waiting', archived: false, cancelable: true, cancelBlockReason: null },
        { id: 'q3', no: 3, kanban: 'K-3', taken: 10, printedQty: 0, printedKanbans: 0, printStatus: 'pending', status: 'waiting', archived: true, cancelable: false, cancelBlockReason: 'Antrean sudah dibatalkan.' },
      ],
    },
    {
      line: 'Robot G',
      partNumber: 'PN-1',
      model: 'M1',
      productionDate: '2026-12-22',
      targetShift: 2,
      plannedUnits: 1,
      printedUnits: 0,
      remainingUnits: 1,
      cancelledUnits: 0,
      cancelableUnits: 1,
      percent: 0,
      queueItems: [
        { id: 'q4', no: 4, kanban: 'K-4', taken: 10, printedQty: 0, printedKanbans: 0, printStatus: 'pending', status: 'waiting', archived: false, cancelable: true, cancelBlockReason: null },
      ],
    },
  ],
}

describe('Weekly plan partial cancellation UI', () => {
  test('selects active items for the requested shift and excludes archived items', () => {
    const shift1 = getShiftCancelItems(progress, 1)
    assert.deepEqual(shift1.map((item) => item.id), ['q1', 'q2'])
    assert.equal(shift1[0].line, 'Robot G')
    assert.equal(shift1[0].partNumber, 'PN-1')
    assert.equal(shift1[0].productionDate, '2026-12-22')
    assert.deepEqual(getCancelableIds(shift1), ['q1'])
    assert.deepEqual(getShiftCancelItems(progress, 2).map((item) => item.id), ['q4'])
  })

  test('payload filters ineligible ids, trims reason, and omits empty optional fields', () => {
    assert.deepEqual(
      buildCancelItemsInput(1, new Set(['q1', 'q2', 'q1']), ['q1'], '  sisa belum dicetak  '),
      { targetShift: 1, queueItemIds: ['q1'], reason: 'sisa belum dicetak' },
    )
    assert.deepEqual(buildCancelItemsInput(2, new Set(), ['q4'], '   '), { targetShift: 2 })
    assert.deepEqual(buildCancelItemsInput(1, new Set(), [], ''), { targetShift: 1 })
  })

  test('cancelWeeklyPlanItems sends the plan-scoped POST payload', async () => {
    assert.match(apiSource, /export interface WeeklyPlanCancelItemsInput/)
    assert.match(apiSource, /export async function cancelWeeklyPlanItems/)

    const originalFetch = globalThis.fetch
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    let requestedUrl = ''
    let requestedMethod = ''
    let requestedBody = ''
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => null, removeItem: () => undefined, setItem: () => undefined },
    })
    globalThis.fetch = async (input, init) => {
      requestedUrl = String(input)
      requestedMethod = init?.method ?? ''
      requestedBody = String(init?.body ?? '')
      return new Response(JSON.stringify({
        planId: 'plan 1',
        targetShift: 2,
        cancelled: [{ id: 'q4', partNumber: 'PN-1', productionDate: '2026-12-22', pcs: 10 }],
        preserved: [],
        progress,
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    try {
      const { cancelWeeklyPlanItems } = await import('../src/lib/weeklyPlanApi')
      const response = await cancelWeeklyPlanItems('plan 1', {
        targetShift: 2,
        queueItemIds: ['q4'],
        reason: 'Sisa belum dicetak',
      })
      assert.equal(requestedUrl, '/api/weekly-plan/plan%201/cancel-items')
      assert.equal(requestedMethod, 'POST')
      assert.deepEqual(JSON.parse(requestedBody), {
        targetShift: 2,
        queueItemIds: ['q4'],
        reason: 'Sisa belum dicetak',
      })
      assert.equal(response.targetShift, 2)
      assert.equal(response.cancelled[0].id, 'q4')
    } finally {
      globalThis.fetch = originalFetch
      if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
      else Object.defineProperty(globalThis, 'localStorage', originalStorage)
    }
  })

  test('dialog exposes shift selection, eligible-only checkboxes, select-all, reason, and preserved result', () => {
    assert.match(dialog, /FormDialog/)
    assert.match(dialog, /Batalkan Sebagian Antrean/)
    assert.match(dialog, /\[1, 2\] as const/)
    assert.match(dialog, /Pilih semua sisa belum tercetak/)
    assert.match(dialog, /getShiftCancelItems\(progress, targetShift\)/)
    assert.match(dialog, /getCancelableIds\(items\)/)
    assert.match(dialog, /buildCancelItemsInput\(targetShift, selectedIds, cancelableIds, reason\)/)
    assert.match(dialog, /disabled=\{blocked \|\| submitting\}/)
    assert.match(dialog, /item\.cancelBlockReason/)
    assert.match(dialog, /result\.preserved/)
    assert.match(dialog, /cancelWeeklyPlanItems\(planId, input\)/)
    assert.match(dialog, /onCancelled\(response\)/)
  })

  test('detail page shows partial cancel to Admin and Leader only on approved released plans', () => {
    assert.match(detail, /const isLeader = user\?\.role === 'leader'/)
    assert.match(detail, /const canCancelPartial = \(isAdmin \|\| isLeader\) && plan\?\.status === 'approved' && released &&\s*!!progress\?\.released && progress\.totals\.plannedUnits > 0/)
    assert.match(detail, /Batalkan Sebagian Antrean/)
    assert.match(detail, /<CancelWeeklyPlanItemsDialog/)
    assert.match(detail, /onCancelled=\{handleItemsCancelled\}/)
    assert.match(detail, /setProgress\(response\.progress\)/)
    assert.match(detail, /void loadPlan\(\)/)
    assert.match(detail, /void loadProgress\(\)/)
    assert.match(detail, /setHistoryRetry\(\(retry\) => retry \+ 1\)/)
  })

  test('Leader does not gain Admin-only controls on list or detail pages', () => {
    assert.match(detail, /isAdmin && plan\.status === 'draft'/)
    assert.match(detail, /isAdmin && operationsEnabled && plan\.status === 'approved' && canEditCurrentPlan/)
    assert.match(detail, /isAdmin && result && result\.operationalReady && !isRobotGPilot/)
    assert.match(detail, /isAdmin && result && result\.operationalReady && plan\?\.status === 'approved'/)
    assert.match(list, /isAdmin && \(/)
    assert.match(list, /disabled=\{!isAdmin \|\| !editable \|\| deleting === plan\.id\}/)
    assert.match(list, /\{isAdmin && \['draft', 'approved', 'cancelled'\]\.includes\(plan\.status\) &&/)
  })

  test('Leader can see Weekly Plan navigation and read routes, but form routes stay Admin-only', async () => {
    const { rolesForPath } = await import('../src/config/access')
    const { visibleNavigation } = await import('../src/data/navigation')

    assert.deepEqual(rolesForPath('/production/weekly-plan'), ['admin', 'leader'])
    assert.deepEqual(rolesForPath('/production/weekly-plan/plan-1'), ['admin', 'leader'])
    assert.deepEqual(rolesForPath('/production/weekly-plan/new'), ['admin'])
    assert.deepEqual(rolesForPath('/production/weekly-plan/edit/plan-1'), ['admin'])

    const leaderNavigation = visibleNavigation('leader')
    const weeklyPlan = leaderNavigation.find((group) => group.id === 'weeklyPlan')
    assert.ok(weeklyPlan, 'leader must see Rencana Mingguan')
    assert.ok(weeklyPlan.items?.some((item) => item.label === 'Daftar Rencana' && item.path === '/production/weekly-plan'))
    assert.ok(!visibleNavigation('operator_assy').some((group) => group.id === 'weeklyPlan'))
  })
})
