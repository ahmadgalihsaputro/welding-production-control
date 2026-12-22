import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { authorizePrint } from '../../src/shared/queueAccess'
import { queueCancelBlockReason, queueRestoreBlockReason } from '../../src/modules/production/queueLifecycle'

const activeItem = {
  line: 'Robot G',
  type: 'Assy',
  partNumber: 'PN-1',
  targetShift: 1 as const,
  archived: false,
  status: 'waiting',
  printStatus: 'pending',
  printedQty: 0,
}

const assyArea = [{ line: 'Robot G', type: 'Assy', partNumbers: [] }]

test('archived queue item cannot be printed even by admin', () => {
  assert.equal(authorizePrint('admin', { ...activeItem, archived: true }, [], 1).ok, false)
})

test('archived queue item cannot be printed by an operator', () => {
  const result = authorizePrint('operator_assy', { ...activeItem, archived: true }, assyArea, 1)
  assert.equal(result.ok, false)
  assert.match(result.ok ? '' : result.message, /dibatalkan/i)
})

test('active pending queue item stays printable', () => {
  assert.deepEqual(authorizePrint('operator_assy', activeItem, assyArea, 1), { ok: true })
})

test('cancel is allowed only for an active pending item with no print output', () => {
  assert.equal(queueCancelBlockReason(activeItem), null)
})

test('cancel rejects an already archived item', () => {
  assert.match(queueCancelBlockReason({ ...activeItem, archived: true }) ?? '', /dibatalkan/i)
})

test('cancel rejects an item that already printed', () => {
  assert.match(queueCancelBlockReason({ ...activeItem, printedQty: 10 }) ?? '', /dicetak/i)
})

test('cancel rejects an item while print is being sent', () => {
  assert.match(queueCancelBlockReason({ ...activeItem, printStatus: 'printing' }) ?? '', /cetak/i)
})

test('cancel rejects an item with an uncertain print result', () => {
  assert.match(queueCancelBlockReason({ ...activeItem, printStatus: 'unknown' }) ?? '', /cetak/i)
})

test('cancel rejects a completed item', () => {
  assert.match(queueCancelBlockReason({ ...activeItem, status: 'complete' }) ?? '', /selesai/i)
})

test('print reservation claim requires archived false in the conditional update', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  const routeStart = source.indexOf("router.post('/spool'")
  const routeEnd = source.indexOf('const testPrintSchema', routeStart)
  const route = source.slice(routeStart, routeEnd)
  assert.ok(route.includes('queueItem.archived'), 'spool route must reject archived queue items')
  const claimStart = route.indexOf('tx.queueItem.updateMany')
  const claim = route.slice(claimStart, route.indexOf('tx.queuePrintJob.create', claimStart))
  assert.ok(claim.includes('archived: false'), 'atomic print claim must require archived false')
})

test('print finalization refuses to Store In an archived queue item', () => {
  const source = readFileSync(new URL('../../src/modules/printing/queuePrint.ts', import.meta.url), 'utf8')
  const updateStart = source.indexOf('tx.queueItem.updateMany')
  const update = source.slice(updateStart, source.indexOf('applyStockMovement', updateStart))
  assert.ok(update.includes('archived: false'), 'finalize must require archived false before Store In')
})

test('a cancelled item can be restored only while its collect stock is still taken', () => {
  assert.equal(queueRestoreBlockReason({ archived: true }, false), null)
  assert.match(queueRestoreBlockReason({ archived: true }, true) ?? '', /stok.*dikembalikan/i)
  assert.match(queueRestoreBlockReason({ archived: false }, false) ?? '', /tidak dalam status dibatalkan/i)
})
