import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
  'utf8',
)

test('leader queue covers both shifts instead of requiring a shift assignment', () => {
  assert.ok(
    source.includes('isLeader || (activeShift !== undefined && item.targetShift === activeShift)'),
    'leader queue must not filter by the leader account shift',
  )
  assert.ok(
    !source.includes('!isAdmin && !activeShift && ('),
    'leader must not see the non-shift warning',
  )
})

test('leader print uses the queue item shift', () => {
  assert.ok(
    source.includes('const shift = isLeader ? target?.targetShift ?? undefined : activeShift'),
    'leader print must complete the item on its own shift',
  )
})
