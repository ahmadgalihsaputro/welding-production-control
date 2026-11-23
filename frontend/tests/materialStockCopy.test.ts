import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stockCloseCopy } from '../src/data/materialStockCopy.js'

test('supplier copy says stock moves when admin closes the queue', () => {
  const copy = stockCloseCopy({
    stockMovedAtScan: false,
    destination: 'Supplier',
    quantity: '10',
    partNumber: 'P-1',
    code: 'SQ-1',
  })
  assert.ok(copy.confirm.includes('belum mengubah stok'))
  assert.ok(copy.confirm.includes('dikirim ke supplier'))
  assert.ok(copy.notice.includes('dikirim ke supplier'))
})

test('legacy scan copy still says stock already left the store', () => {
  const copy = stockCloseCopy({
    stockMovedAtScan: true,
    destination: 'Supplier',
    quantity: '10',
    partNumber: 'P-1',
    code: 'SQ-1',
  })
  assert.ok(copy.confirm.includes('sudah dikurangi'))
  assert.ok(copy.notice.includes('keluar dari Store'))
})

test('manual receiving copy says stock is added on close', () => {
  const copy = stockCloseCopy({
    stockMovedAtScan: false,
    destination: 'Store',
    quantity: '10',
    partNumber: 'P-1',
    code: 'RC-1',
  })
  assert.ok(copy.confirm.includes('belum mengubah stok'))
  assert.ok(copy.notice.includes('ditambahkan ke stok'))
})
