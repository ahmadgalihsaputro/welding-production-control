import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=public'
process.env.JWT_SECRET ??= 'scan-rate-limit-test'

const { hashRateLimitCredential } = await import('../src/middleware/rateLimit.js')

test('rate limit key hashes credential', () => {
  const plain = 'SCN-D5885F64'
  const key = hashRateLimitCredential(plain)
  assert.match(key, /^[a-f0-9]{64}$/)
  assert.ok(!key.includes(plain))
})

test('hashRateLimitCredential hashes undefined as sha-256 of empty input', () => {
  // Known SHA-256 digest of the empty string.
  assert.equal(
    hashRateLimitCredential(undefined),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  )
})

test('hashRateLimitCredential is deterministic and never echoes plaintext', () => {
  assert.equal(hashRateLimitCredential('Bearer abc'), hashRateLimitCredential('Bearer abc'))
  assert.notEqual(hashRateLimitCredential('Bearer abc'), hashRateLimitCredential('Bearer abd'))
  assert.ok(!hashRateLimitCredential('Bearer abc').includes('Bearer abc'))
})

test('scanLimiter keys requests by ip plus hashed credential', () => {
  const source = readFileSync(new URL('../src/middleware/rateLimit.ts', import.meta.url), 'utf8')
  assert.ok(
    source.includes('`${req.ip}:${hashRateLimitCredential(authHeader ?? prefixPairing ?? bodyPairing)}`'),
  )
  assert.ok(source.includes('splitScanCode(req.body?.code)'))
  assert.ok(!source.includes('`${req.ip}:${req.headers.authorization ?? \'\'}`'))
})
