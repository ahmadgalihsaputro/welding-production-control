import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
  'utf8',
)

test('queue label print spools one Kanban without completing production', () => {
  const block = source.slice(source.indexOf('const handlePrintGroup'), source.indexOf('const getDefaultQty'))
  assert.ok(block.includes('spoolKanbanLabel('), 'queue label must use the Windows spooler path')
  assert.ok(block.includes('getQueueLabel(item.id)'), 'label data must be refreshed before each print')
  assert.ok(block.includes('requestId: crypto.randomUUID()'), 'each print attempt must have an idempotency key')
  assert.ok(!block.includes('printProductionKanban('), 'queue label print must not complete production')
})

test('Kanban quantity selector is bounded by the labels available in the group', () => {
  assert.ok(source.includes('qty > group.availableKanbans'))
  assert.ok(source.includes('max={availableKanbans}'))
  assert.ok(source.includes('unknownCount > 0'))
})

test('queue cards do not expose priority or reorder controls', () => {
  const cards = source.slice(source.indexOf('<div className="queue-cards production-queue-cards">'), source.indexOf('<div className="grid grid-2">'))
  assert.ok(!cards.includes('ArrowUp'))
  assert.ok(!cards.includes('ArrowDown'))
  assert.ok(!cards.includes('updateQueuePriority'))
  assert.ok(!cards.includes('reorderProductionQueue'))
})
