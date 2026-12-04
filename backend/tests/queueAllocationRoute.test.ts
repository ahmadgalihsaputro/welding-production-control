import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/routes/production.ts', import.meta.url), 'utf8')

test('queue allocation endpoint is Admin/Leader only and conditional', () => {
  const start = source.indexOf("'/queue/:id/allocate'")
  const block = source.slice(start, source.indexOf("router.delete(", start))
  assert.ok(start > -1)
  assert.ok(block.includes("requireRole('admin', 'leader')"))
  assert.ok(block.includes('queueAllocationError(item)'))
  assert.ok(block.includes('targetShift: null'), 'update must only claim items without a target shift')
  assert.ok(block.includes("kind: 'updated'"), 'allocation must notify queue subscribers')
})

test('legacy production print refuses items that already use the label print flow', () => {
  const marker = source.indexOf("'/queue/:id/print'")
  const start = source.lastIndexOf('router.post(', marker)
  const block = source.slice(start, source.indexOf('\nrouter.', start + 1))
  assert.ok(start > -1)
  assert.ok(block.includes('queuePrintJob.findFirst'), 'must look for an existing spool job')
  assert.ok(block.includes('status(409)'), 'must reject the legacy path to avoid double stock')
})
