import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
  'utf8',
)

test('queue label print spools one Kanban without completing production', () => {
  const start = source.indexOf('const handlePrintGroup')
  const block = source.slice(start, source.indexOf('return (', start))
  assert.ok(block.includes('spoolKanbanLabel('), 'queue label must use the Windows spooler path')
  assert.ok(block.includes('getQueueLabel(item.id)'), 'label data must be refreshed before each print')
  assert.ok(block.includes('requestId: crypto.randomUUID()'), 'each print attempt must have an idempotency key')
  assert.ok(!block.includes('printProductionKanban('), 'queue label print must not complete production')
})

test('one quantity input controls all Kanbans printed from a queue group', () => {
  const start = source.indexOf('<footer className="production-queue-card__actions">')
  const actions = source.slice(start, source.indexOf('</footer>', start))
  assert.ok(source.includes('qty > group.availableKanbans'))
  assert.ok(actions.includes('max={availableKanbans}'))
  assert.ok(source.includes('printQuantities[group.key]'))
  assert.ok(actions.includes('handlePrintGroup(group, currentQty)'))
  assert.ok((actions.match(/<Button/g) ?? []).length >= 1)
  assert.equal((actions.match(/<input/g) ?? []).length, 1)
  assert.ok(source.includes('unknownCount > 0'))
})

test('queue cards do not expose priority or reorder controls', () => {
  const cards = source.match(/<article\b[^>]*className="queue-card production-queue-card">[\s\S]*?<\/article>/)?.[0]
  assert.ok(cards, 'queue card markup must exist')
  assert.ok(!cards.includes('ArrowUp'))
  assert.ok(!cards.includes('ArrowDown'))
  assert.ok(!cards.includes('updateQueuePriority'))
  assert.ok(!cards.includes('reorderProductionQueue'))
})

test('the group remains printable when another item has an uncertain print result', () => {
  const actionsStart = source.indexOf('<footer className="production-queue-card__actions">')
  const actions = source.slice(actionsStart, source.indexOf('</footer>', actionsStart))
  assert.ok(actions.includes('disabled={Boolean(printState || printBlockedReason)}'))
  assert.ok(!actions.includes('unknownCount'))
  assert.ok(source.includes('Periksa printer sebelum mencoba ulang item yang hasilnya belum pasti.'))
})

test('only the requested queue group shows sending and success feedback', () => {
  assert.ok(source.includes('printFeedback.get(group.key)'), 'each card must read its own print status')
  assert.ok(source.includes("loading={printState === 'sending'}"))
  assert.ok(source.includes("printState === 'success' ? <Check"))
  assert.ok(source.includes('availableKanbans > 0 || printState'), 'finish feedback can outlast available Kanbans')
})

test('queue card element ids are scoped to a unique rendered card id', () => {
  assert.ok(source.includes('useId()'))
  assert.ok(source.includes('cardIdByKey'))
  assert.ok(source.includes('const cardId = cardIdByKey.get(group.key)'))
  assert.ok(!source.includes('queue-part-${group.key}'))
  assert.ok(!source.includes('queue-print-${group.key}'))
  assert.ok(!source.includes('queue-plan-${group.key}'))
  assert.ok(!source.includes('print-quantity-${group.key}'))
})
