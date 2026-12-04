import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countAllocatedQueueItems, unallocatedQueueItems } from '../src/lib/queueAllocation'

const items = [
  { id: 'a', targetShift: null, line: 'Robot G' },
  { id: 'b', targetShift: 1, line: 'Robot G' },
  { id: 'c', targetShift: 2, line: 'Robot H' },
  { id: 'd', line: 'Robot H' },
]

test('queue items without a target shift are the only ones shown for allocation', () => {
  assert.deepEqual(
    unallocatedQueueItems(items, 'all').map((item) => item.id),
    ['a', 'd'],
  )
  assert.deepEqual(
    unallocatedQueueItems(items, 'Robot G').map((item) => item.id),
    ['a'],
  )
})

test('allocated count matches the active line', () => {
  assert.equal(countAllocatedQueueItems(items, 'all'), 2)
  assert.equal(countAllocatedQueueItems(items, 'Robot G'), 1)
  assert.equal(countAllocatedQueueItems(items, 'Robot H'), 1)
})
