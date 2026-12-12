import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parsePhysicalCount } from '../src/lib/stockBaseline.js'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('../src/pages/inventory/StockBaselinePage.tsx')

test('input kosong invalid, bukan nol', () => {
  assert.equal(parsePhysicalCount(''), null)
  assert.equal(parsePhysicalCount('   '), null)
})

test('nol eksplisit valid', () => {
  assert.equal(parsePhysicalCount('0'), 0)
  assert.equal(parsePhysicalCount(' 0 '), 0)
})

test('integer non-negatif valid', () => {
  assert.equal(parsePhysicalCount('150'), 150)
})

test('pecahan, negatif, dan teks invalid', () => {
  assert.equal(parsePhysicalCount('1.5'), null)
  assert.equal(parsePhysicalCount('-1'), null)
  assert.equal(parsePhysicalCount('abc'), null)
  assert.equal(parsePhysicalCount('1e3'), null)
})

test('pending changes dihitung dari seluruh data, bukan filteredRows', () => {
  assert.match(page, /const pendingRows = useMemo\(\(\) => rowsWithCalc\.filter/)
  assert.doesNotMatch(page, /const pendingRows = useMemo\(\(\) => filteredRows\.filter/)
})

test('tidak ada fallback otomatis ke nol untuk input kosong', () => {
  assert.doesNotMatch(page, /Number\(.*target\.value\)\s*\|\|\s*0/)
  assert.doesNotMatch(page, /physicalCounts/)
})

test('idempotency key dibuat per operasi dan dibuang setelah sukses', () => {
  assert.match(page, /crypto\.randomUUID\(\)/)
  assert.match(page, /attemptKeys\.current\[partNumber\] = /)
  assert.match(page, /delete attemptKeys\.current\[partNumber\]/)
  assert.doesNotMatch(page, /sessionIdemKey/)
})

test('409 hanya sukses bila backend membuktikan DUPLICATE_SAME_OPERATION', () => {
  assert.match(page, /code === 'DUPLICATE_SAME_OPERATION'/)
  assert.match(page, /IDEMPOTENCY_CONFLICT|Konflik idempotency/)
})
