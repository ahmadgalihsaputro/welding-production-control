import assert from 'node:assert/strict'
import { test } from 'node:test'
import { productionScanRouting } from '../src/lib/queue.js'

test('sub assy kanban enters the queue directly on scan', () => {
  const routing = productionScanRouting('Sub_Assy')
  assert.equal(routing.directQueue, true)
  assert.equal(routing.status, 'allocated')
  assert.match(routing.auditTitle, /langsung masuk antrean produksi/)
})

test('assy kanban still waits for admin allocation', () => {
  const routing = productionScanRouting('Assy')
  assert.equal(routing.directQueue, false)
  assert.equal(routing.status, 'pending')
  assert.match(routing.auditTitle, /menunggu alokasi/)
})
