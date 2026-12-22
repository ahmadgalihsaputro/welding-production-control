import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { printRecoveryBlockReason } from '../../src/modules/printing/printRecovery.js'

const unknownItem = {
  archived: false,
  status: 'waiting',
  printStatus: 'unknown',
  printedQty: 0,
  taken: 10,
}
const unknownJobs = [{ spoolStatus: 'unknown' }]

test('confirm-printed is allowed only for an uncertain print state', () => {
  assert.equal(printRecoveryBlockReason(unknownItem, unknownJobs, 'confirm-printed'), null)
  assert.match(
    printRecoveryBlockReason({ ...unknownItem, printStatus: 'pending' }, [], 'confirm-printed') ?? '',
    /tidak perlu dipulihkan/i,
  )
  assert.match(
    printRecoveryBlockReason({ ...unknownItem, printStatus: 'printed' }, [], 'confirm-printed') ?? '',
    /tidak perlu dipulihkan/i,
  )
})

test('recovery refuses to guess while a spool job is still being sent', () => {
  const sendingJobs = [{ spoolStatus: 'sending' }]
  assert.match(
    printRecoveryBlockReason(unknownItem, sendingJobs, 'confirm-printed') ?? '',
    /masih dikirim|belum pasti/i,
  )
  assert.match(
    printRecoveryBlockReason(unknownItem, sendingJobs, 'mark-failed') ?? '',
    /masih dikirim|belum pasti/i,
  )
})

test('mark-failed returns the item to pending without losing print history', () => {
  assert.equal(printRecoveryBlockReason(unknownItem, unknownJobs, 'mark-failed'), null)
  assert.match(
    printRecoveryBlockReason({ ...unknownItem, archived: true }, unknownJobs, 'mark-failed') ?? '',
    /dibatalkan/i,
  )
  assert.match(
    printRecoveryBlockReason({ ...unknownItem, status: 'complete' }, unknownJobs, 'mark-failed') ?? '',
    /selesai/i,
  )
})

test('confirm-printed refuses an item whose quantity is already fully recorded', () => {
  assert.match(
    printRecoveryBlockReason(
      { ...unknownItem, printedQty: 10 },
      unknownJobs,
      'confirm-printed',
    ) ?? '',
    /sudah tercatat penuh/i,
  )
})

test('recovery route is admin only and requires a reason for audit', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  const start = source.indexOf("'/print/recover'")
  assert.ok(start > -1, 'print recovery route must exist')
  const route = source.slice(start, source.indexOf('const testPrintSchema', start))
  assert.ok(route.includes("requireRole('admin')"), 'print recovery must be admin only')
  assert.ok(route.includes('reason'), 'print recovery must record a reason')
  const lib = readFileSync(new URL('../../src/modules/printing/printRecovery.ts', import.meta.url), 'utf8')
  assert.ok(lib.includes('auditLog'), 'print recovery must write an audit log in its transaction')
})

test('confirm-printed uses one conditional Store In reference', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printRecovery.ts', import.meta.url), 'utf8')
  const start = source.indexOf("action === 'confirm-printed'")
  const block = source.slice(start, source.indexOf("action === 'mark-failed'", start))
  assert.ok(block.includes('applyStockMovement'), 'confirm-printed must Store In once')
  assert.ok(block.includes('PRINT-RECOVER:'), 'Store In must carry an idempotent reference')
  assert.ok(block.includes('printedQty: item.printedQty'), 'update must be conditional on the read value')
})
