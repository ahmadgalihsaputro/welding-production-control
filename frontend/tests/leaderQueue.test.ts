import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
  'utf8',
)

test('operator queue covers both shifts instead of requiring a matching target shift', () => {
  assert.ok(
    !source.includes('item.targetShift === activeShift'),
    'queue must not filter by the active target shift',
  )
  assert.ok(
    !source.includes('!isAdmin && !activeShift && ('),
    'operator must not see the non-shift warning',
  )
})

test('leader can print the label without completing production on the queue item', () => {
  assert.ok(
    source.includes("t('Scan Shift', 'Scan Shift')"),
    'queue labels must retain the stored work/scan shift',
  )
  assert.ok(
    source.includes("t('Produksi Shift', 'Production Shift')"),
    'queue labels must show the target shift separately',
  )
  assert.ok(source.includes('spoolKanbanLabel(printer, png'))
  assert.ok(!source.includes('printProductionKanban('))
})
