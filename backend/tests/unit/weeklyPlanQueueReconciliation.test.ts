import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  reconcileWeeklyPlanQueue,
  type ScheduledQueueItem,
} from '../../src/modules/weekly-plan/weeklyPlanQueueReconciliation.js'

const now = new Date('2026-12-21T02:00:00.000Z')
const item = (id: string, changes: Record<string, unknown> = {}) => ({
  id,
  line: 'Robot G',
  type: 'Assy',
  partNumber: 'PN-1',
  productionDate: '2026-12-21',
  targetShift: 1,
  planStatus: 'planned',
  taken: 10,
  status: 'waiting',
  printStatus: 'pending',
  printedQty: 0,
  printedKanbans: 0,
  archived: false,
  no: Number(id.replace(/\D/g, '')) || 0,
  ...changes,
})
const unit = (pcs: number, changes: Record<string, unknown> = {}) => ({
  partNumber: 'PN-1',
  productionDate: '2026-12-21',
  targetShift: 1 as const,
  pcs,
  ...changes,
})

test('preserves exact kanbans and only archives or creates editable differences', () => {
  const result = reconcileWeeklyPlanQueue(
    [item('queue-1', { taken: 10 }), item('queue-2', { taken: 20 })],
    [unit(10), unit(10)],
    now,
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.keepIds, ['queue-1'])
  assert.deepEqual(result.archiveIds, ['queue-2'])
  assert.deepEqual(result.createUnits.map((entry) => entry.pcs), [10])
})

test('blocks removal of printed or started kanbans', () => {
  for (const locked of [
    item('queue-running', { status: 'running' }),
    item('queue-complete', { status: 'complete' }),
    item('queue-printing', { printStatus: 'printing' }),
    item('queue-print-unknown', { printStatus: 'unknown' }),
    item('queue-printed', { printStatus: 'printed', printedKanbans: 1 }),
    item('queue-counted', { printedQty: 1 }),
  ]) {
    const result = reconcileWeeklyPlanQueue([locked], [], now)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.blockers[0].code, 'QUEUE_ITEM_LOCKED')
  }
})

test('allows resizing waiting work in the active and future shifts', () => {
  const result = reconcileWeeklyPlanQueue(
    [
      item('queue-active'),
      item('queue-future', { productionDate: '2026-12-22', targetShift: 1 }),
    ],
    [unit(20), unit(20, { productionDate: '2026-12-22', targetShift: 1 })],
    now,
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.archiveIds, ['queue-active', 'queue-future'])
  assert.deepEqual(result.createUnits.map((entry) => entry.pcs), [20, 20])
})

test('matches locked duplicates before editable duplicates when reducing a slot', () => {
  const result = reconcileWeeklyPlanQueue(
    [
      item('queue-waiting-1', { no: 1 }),
      item('queue-printed-2', { no: 2, printStatus: 'printed', printedKanbans: 1 }),
    ],
    [unit(10)],
    now,
  )

  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.keepIds, ['queue-printed-2'])
  assert.deepEqual(result.archiveIds, ['queue-waiting-1'])
  assert.deepEqual(result.createUnits, [])
})

test('blocks moving past-shift work even when it has not started', () => {
  const result = reconcileWeeklyPlanQueue(
    [item('queue-past', { productionDate: '2026-12-20' })],
    [],
    now,
  )
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.blockers[0].code, 'PAST_SCHEDULE_LOCKED')
})

test('blocks adding work to a past shift', () => {
  const result = reconcileWeeklyPlanQueue(
    [],
    [unit(10, { productionDate: '2026-12-20' })],
    now,
  )
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.blockers[0].code, 'PAST_SCHEDULE_LOCKED')
})

test('blocks linked queue items with invalid schedule metadata', () => {
  const malformed = item('queue-invalid', {
    productionDate: null,
  }) as unknown as ScheduledQueueItem
  const result = reconcileWeeklyPlanQueue([malformed], [], now)
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.blockers[0].code, 'INVALID_SCHEDULE_LOCKED')
})

test('keeps an exact printed kanban unchanged and adds a future shift unit', () => {
  const printed = item('queue-printed', {
    productionDate: '2026-12-22',
    targetShift: 2,
    printStatus: 'printed',
    printedKanbans: 1,
  })
  const result = reconcileWeeklyPlanQueue(
    [printed],
    [unit(10, { productionDate: '2026-12-22', targetShift: 2 }), unit(20, { productionDate: '2026-12-22', targetShift: 2 })],
    now,
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.keepIds, ['queue-printed'])
  assert.deepEqual(result.archiveIds, [])
  assert.deepEqual(result.createUnits.map((entry) => entry.pcs), [20])
})
