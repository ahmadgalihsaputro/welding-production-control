import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  hideActiveScheduledQueueItems,
  isCurrentQueueRefreshRequest,
  nextJakartaShiftBoundary,
} from '../src/lib/queueScheduleRefresh'

test('next Jakarta shift boundary handles both handovers and midnight', () => {
  assert.equal(
    nextJakartaShiftBoundary(new Date('2026-12-21T03:00:00.000Z')).toISOString(),
    '2026-12-21T13:30:00.000Z',
  )
  assert.equal(
    nextJakartaShiftBoundary(new Date('2026-12-21T13:29:59.000Z')).toISOString(),
    '2026-12-21T13:30:00.000Z',
  )
  assert.equal(
    nextJakartaShiftBoundary(new Date('2026-12-21T13:30:00.000Z')).toISOString(),
    '2026-12-22T00:30:00.000Z',
  )
  assert.equal(
    nextJakartaShiftBoundary(new Date('2026-12-22T00:30:00.000Z')).toISOString(),
    '2026-12-22T13:30:00.000Z',
  )
})

test('boundary cleanup hides only scheduled active queue items', () => {
  const item = (id: string, scheduleState: 'active' | 'scheduled' | null) => ({
    id,
    no: 1,
    partNumber: 'PN-1',
    model: 'MODEL-1',
    type: 'Assy' as const,
    line: 'Robot G' as const,
    targetShift: 1 as const,
    kanban: id,
    taken: 10,
    stock: 0,
    time: '08:00',
    priority: 'normal' as const,
    status: 'waiting' as const,
    scheduleState,
  })
  const items = [
    item('active', 'active'),
    item('future', 'scheduled'),
    item('legacy', null),
  ]

  assert.deepEqual(
    hideActiveScheduledQueueItems(items).map((queueItem) => queueItem.id),
    ['future', 'legacy'],
  )
})

test('a late response from the prior shift cannot overwrite the latest queue response', () => {
  let currentRequest = 0
  let items: string[] = []
  const oldShiftRequest = ++currentRequest
  const newShiftRequest = ++currentRequest

  if (isCurrentQueueRefreshRequest(newShiftRequest, currentRequest)) items = ['shift-2']
  if (isCurrentQueueRefreshRequest(oldShiftRequest, currentRequest)) items = ['shift-1']

  assert.deepEqual(items, ['shift-2'])
})
