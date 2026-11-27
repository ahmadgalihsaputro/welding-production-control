import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:postgres@localhost:5432/wpc?schema=public'

const { deriveHidIdempotencyKey } = await import('../src/lib/scan.js')

const base = {
  actorId: 'user-1',
  pairingCode: 'SCN-D5885F64',
  code: ' P-1 ',
  now: 10_000,
}

test('HID idempotency key is stable inside one bucket', () => {
  assert.equal(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, now: 10_999 }),
  )
})

test('HID idempotency key changes in the next bucket', () => {
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, now: 12_000 }),
  )
})

test('HID idempotency key normalizes code but separates actor, pairing, and code', () => {
  assert.equal(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, code: 'p-1' }),
  )
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, actorId: 'user-2' }),
  )
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, pairingCode: 'SCN-OTHER123' }),
  )
  assert.notEqual(
    deriveHidIdempotencyKey(base),
    deriveHidIdempotencyKey({ ...base, code: 'P-2' }),
  )
  assert.match(deriveHidIdempotencyKey(base), /^[a-f0-9]{64}$/)
})
