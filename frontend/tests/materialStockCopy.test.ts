import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stockCloseCopy } from '../src/data/materialStockCopy.js'

test('scan request copy says stock already left the store', () => {
  const copy = stockCloseCopy({
    stockMovedAtScan: true,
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
    quantity: '10',
    partNumber: 'P-1',
    code: 'RC-1',
  })
  assert.ok(copy.confirm.includes('belum mengubah stok'))
  assert.ok(copy.notice.includes('ditambahkan ke stok'))
})
