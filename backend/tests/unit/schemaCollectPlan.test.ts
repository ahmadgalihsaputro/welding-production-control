import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const schema = readFileSync(new URL('../../prisma/schema.prisma', import.meta.url), 'utf8')

test('schema defines CollectPlan and KanbanScanEvent', () => {
  assert.match(schema, /model CollectPlan \{/)
  assert.match(schema, /model KanbanScanEvent \{/)
  assert.match(schema, /collectDate\s+DateTime\s+@db\.Date/)
  assert.match(schema, /qtyPerKanbanAtPlan\s+Int/)
})

test('queue and completed box carry kanbanId trace fields', () => {
  assert.match(schema, /model QueueItem[\s\S]*kanbanId\s+String\?/)
  assert.match(schema, /model QueueItem[\s\S]*planStatus\s+String\?/)
  assert.match(schema, /model CompletedBox[\s\S]*kanbanId\s+String\?/)
})
