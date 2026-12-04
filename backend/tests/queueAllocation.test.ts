import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queueAllocationError } from '../src/lib/queueAllocation.js'

test('unallocated active queue item can be allocated', () => {
  assert.equal(queueAllocationError({ targetShift: null, status: 'pending' }), null)
})

test('already allocated queue item is rejected', () => {
  assert.equal(
    queueAllocationError({ targetShift: 2, status: 'pending' }),
    'Antrean sudah dialokasikan ke Shift 2.',
  )
})

test('completed queue item is rejected before shift check', () => {
  assert.equal(
    queueAllocationError({ targetShift: 1, status: 'complete' }),
    'Antrean sudah selesai dan tidak dapat dialokasikan ulang.',
  )
})
