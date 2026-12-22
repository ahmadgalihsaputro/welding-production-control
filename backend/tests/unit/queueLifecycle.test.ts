import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queueCancelBlockReason, queueRestoreBlockReason } from '../../src/modules/production/queueLifecycle.js'

const managedQueueItem = {
  archived: false,
  status: 'waiting',
  printStatus: 'pending',
  printedQty: 0,
  weeklyPlanReleaseSlotId: 'weekly-slot-1',
}

test('generic cancel and restore leave Weekly Plan queue items to schedule editing', () => {
  assert.match(queueCancelBlockReason(managedQueueItem) ?? '', /Weekly Plan/i)
  assert.match(
    queueRestoreBlockReason({ archived: true, weeklyPlanReleaseSlotId: 'weekly-slot-1' }, false) ?? '',
    /Weekly Plan/i,
  )
})
