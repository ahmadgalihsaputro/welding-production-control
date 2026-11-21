import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveSupplierLine, scanResultQuantity } from '../src/lib/materialScan.js'

test('supplier scan prefers an explicit line from the payload', () => {
  assert.equal(resolveSupplierLine('Line Assy', null), 'Line Assy')
  assert.equal(resolveSupplierLine('  Robot G  ', 'Robot H'), 'Robot G')
})

test('supplier scan falls back to the production part line', () => {
  assert.equal(resolveSupplierLine(null, 'Robot G'), 'Robot G')
  assert.equal(resolveSupplierLine(null, null), null)
})

test('invalid explicit line is ignored instead of routing to an unknown line', () => {
  assert.equal(resolveSupplierLine(123, null), null)
})

test('scan quantity handles production and supplier results', () => {
  assert.equal(scanResultQuantity({ request: { qty: 12, boxes: 1, pcsPerBox: 40 } }), 12)
  assert.equal(scanResultQuantity({ request: { boxes: 2, pcsPerBox: 40 } }), 80)
})
