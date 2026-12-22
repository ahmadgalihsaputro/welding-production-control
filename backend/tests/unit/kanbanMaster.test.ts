import assert from 'node:assert/strict'
import { test } from 'node:test'

const { resolveQtyPerKanban, calcPlanKanban } = await import('../../src/shared/kanbanMaster.js')

test('calcPlanKanban uses ceil and master qty', () => {
  assert.equal(calcPlanKanban(39, 39), 1)
  assert.equal(calcPlanKanban(78, 39), 2)
  assert.equal(calcPlanKanban(40, 39), 2)
})

test('resolveQtyPerKanban prefers KanbanPartConfig quantity', () => {
  const qty = resolveQtyPerKanban({ kanbanConfigQty: 39, stockPackaging: 20, partPackaging: 10 })
  assert.deepEqual(qty, {
    value: 39,
    source: 'KanbanPartConfig.quantity',
    mismatches: ['stockPackaging', 'partPackaging'],
  })
})

test('resolveQtyPerKanban rejects invalid KanbanPartConfig quantity instead of fallback', () => {
  assert.throws(
    () => resolveQtyPerKanban({ kanbanConfigQty: 0, stockPackaging: 20, partPackaging: 10 }),
    /Qty per kanban master tidak ditemukan/,
  )
})
