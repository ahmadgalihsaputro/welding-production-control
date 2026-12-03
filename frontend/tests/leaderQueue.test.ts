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

test('leader can print the label without completing production on the queue item', () => {
  assert.ok(
    source.includes('{group.targetShift &&'),
    'leader queue labels must retain the allocated queue shift',
  )
  assert.ok(source.includes('spoolKanbanLabel(printer, png'))
  assert.ok(!source.includes('printProductionKanban('))
})
