import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const production = readFileSync(new URL('../../src/modules/production/production.ts', import.meta.url), 'utf8')
const printing = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')

test('manual Admin allocation endpoints are removed', () => {
  assert.ok(!production.includes("'/requests/:id/allocate'"))
  assert.ok(!production.includes("'/queue/:id/allocate'"))
  assert.ok(!production.includes('chooseAllocationShift'))
  assert.ok(!production.includes('queueAllocationError'))
  assert.ok(!production.includes('targetShift: z.number()'))
})

test('label and spool printing enforce the backend effective shift', () => {
  const label = production.slice(production.indexOf("'/queue/:id/label'"), production.indexOf("'/queue/:id/label-print'"))
  assert.ok(label.includes('authorizePrint('))
  assert.ok(label.includes('req.user!.effectiveShift'))

  const spool = printing.slice(printing.indexOf("router.post('/spool'"), printing.indexOf('const testPrintSchema'))
  assert.ok(spool.includes('authorizePrint('))
  assert.ok(spool.includes('req.user!.effectiveShift'))
})

test('legacy production print routes are retired without stock writes', () => {
  const labelPrint = production.slice(production.indexOf("'/queue/:id/label-print'"), production.indexOf('const updateQueueSchema'))
  assert.ok(labelPrint.includes('res.status(410)'))

  const legacyPrint = production.slice(production.indexOf("'/queue/:id/print'"), production.indexOf("router.get('/results'"))
  assert.ok(legacyPrint.includes('res.status(410)'))
  assert.ok(!legacyPrint.includes('completedBox.create'))
  assert.ok(!legacyPrint.includes('applyStockMovement'))
})
