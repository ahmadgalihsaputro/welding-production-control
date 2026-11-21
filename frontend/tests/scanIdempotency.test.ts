import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createIdempotencyKey, idempotencyKeyForScan } from '../src/lib/scanIdempotency.js'

test('falls back when randomUUID is unavailable', () => {
  const key = createIdempotencyKey(() => {
    throw new Error('insecure context')
  })
  assert.ok(key.length >= 8)
  assert.match(key, /^[a-z0-9-]+$/i)
})

test('reuses the key until the logical scan changes or succeeds', () => {
  const first = idempotencyKeyForScan(null, 'P-1', () => 'key-12345678')
  assert.equal(first.key, 'key-12345678')
  assert.equal(idempotencyKeyForScan(first, ' P-1 ', () => 'other-12345678'), first)
  assert.equal(idempotencyKeyForScan(first, 'P-2', () => 'other-12345678').key, 'other-12345678')
  assert.equal(idempotencyKeyForScan(null, 'P-1', () => 'next-12345678').key, 'next-12345678')
})
