import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveSupplierLine, scanResultQuantity, stockMovementForRequest } from '../../src/shared/materialScan.js'

const supplierRequest = {
  kind: 'receiving',
  destination: 'Supplier',
  boxes: 1,
  pcsPerBox: 300,
  stockMovedAtScan: false,
}

test('scan phase tidak pernah memindahkan stok supplier', () => {
  assert.equal(stockMovementForRequest(supplierRequest, 'scan'), null)
})

test('close supplier memotong stok store sekali', () => {
  assert.deepEqual(stockMovementForRequest(supplierRequest, 'close', 'received'), {
    type: 'Supply Issue',
    delta: -300,
  })
})

test('close request lama yang sudah dipotong saat scan tidak memotong stok lagi', () => {
  assert.equal(
    stockMovementForRequest({ ...supplierRequest, stockMovedAtScan: true }, 'close', 'received'),
    null,
  )
})

test('close receiving manual tetap menambah stok', () => {
  assert.deepEqual(
    stockMovementForRequest({ ...supplierRequest, destination: 'Store' }, 'close', 'received'),
    { type: 'Store In', delta: 300 },
  )
})

test('close status waiting tidak memindahkan stok', () => {
  assert.equal(stockMovementForRequest(supplierRequest, 'close', 'waiting'), null)
})

test('close request yang sudah received tidak memotong stok lagi', () => {
  const alreadyReceived = { ...supplierRequest, currentStatus: 'received' }
  assert.equal(stockMovementForRequest(alreadyReceived, 'close', 'received'), null)
})

test('close pickup menulis Collect Pickup dan tetap mengurangi stok', () => {
  const pickup = { ...supplierRequest, destination: 'Store', kind: 'pickup' }
  assert.deepEqual(stockMovementForRequest(pickup, 'close', 'received'), {
    type: 'Collect Pickup',
    delta: -300,
  })
})

test('close return menulis Return Accepted dan tetap menambah stok', () => {
  const returned = { ...supplierRequest, destination: 'Store', kind: 'return' }
  assert.deepEqual(stockMovementForRequest(returned, 'close', 'received'), {
    type: 'Return Accepted',
    delta: 300,
  })
})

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
