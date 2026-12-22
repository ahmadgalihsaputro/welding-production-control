import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeScanCode } from '../../src/shared/scanAccess.js'

const assyBarcode = JSON.stringify({ partType: 'Assy' })
const subAssyBarcode = JSON.stringify({ partType: 'Sub_Assy' })

test('production scan code rejects management', () => {
  assert.equal(authorizeScanCode('management', assyBarcode).ok, false)
})

test('production scan code enforces operator part type', () => {
  assert.equal(authorizeScanCode('operator_sub_assy', assyBarcode).ok, false)
  assert.equal(authorizeScanCode('operator_assy', subAssyBarcode).ok, false)
  assert.equal(authorizeScanCode('operator_assy', assyBarcode).ok, true)
  assert.equal(authorizeScanCode('operator_both', subAssyBarcode).ok, true)
})

test('supplier code has no part type and stays allowed for operators', () => {
  assert.equal(authorizeScanCode('operator_assy', 'PART-123').ok, true)
  assert.equal(authorizeScanCode('management', 'PART-123').ok, false)
})
