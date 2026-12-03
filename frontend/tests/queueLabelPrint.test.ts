import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
  'utf8',
)

test('queue label print spools and records without completing production', () => {
  const block = source.slice(source.indexOf('const spoolQueueLabel'), source.indexOf('const handleQueueLabelPrint'))
  assert.ok(block.includes('spoolKanbanLabel('), 'queue label must use the Windows spooler path')
  assert.ok(block.includes('recordQueueLabelPrint('), 'successful spool must be recorded')
  assert.ok(!block.includes('printProductionKanban('), 'queue label print must not complete production')
})

test('leader can print one label or all filtered labels', () => {
  assert.ok(source.includes('handleQueueLabelPrint(item)'), 'single queue label action must exist')
  assert.ok(source.includes('handlePrintAllLabels'), 'print all labels action must exist')
  assert.ok(source.includes('for (const [index, item] of visibleQueue.entries())'))
})
