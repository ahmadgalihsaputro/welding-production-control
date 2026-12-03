import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/routes/production.ts', import.meta.url), 'utf8')
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8')

test('legacy label-print route is disabled so only the spool endpoint records print jobs', () => {
  const block = source.slice(source.indexOf("'/queue/:id/label-print'"), source.indexOf("const updateQueueSchema"))
  assert.ok(block.includes("requireRole('leader')"), 'queue label print must require the leader role')
  assert.ok(block.includes('res.status(410)'), 'old route must not claim a label was printed')
  assert.ok(!block.includes('queuePrintJob.create'))
})

test('queue label QR carries only the part number', () => {
  const block = source.slice(source.indexOf('async function buildQueueLabel'), source.indexOf("'/queue/:id/label'"))
  assert.ok(block.includes('payload: item.partNumber'), 'queue label must not mint a production kanban identity')
})

test('print job history table is additive', () => {
  assert.ok(schema.includes('model QueuePrintJob'), 'QueuePrintJob must exist')
  assert.ok(schema.includes('@@index([queueItemId])'), 'print jobs must be queryable per queue item')
  assert.ok(schema.includes('idempotencyKey String?  @unique'), 'print requests must be idempotent')
  assert.ok(schema.includes('labelQuantity   Int'), 'idempotency must bind the request to its Kanban quantity')
  assert.ok(schema.includes('spoolStatus    String'), 'print job status must be persisted')
})
