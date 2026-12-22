import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loginRateLimitKey, parseCorsOrigins, printRateLimitKey, rateLimitConfig } from '../../src/shared/securityConfig.js'

test('CORS default allows the local frontend only', () => {
  assert.deepEqual(parseCorsOrigins(undefined), ['http://localhost:5173'])
})

test('CORS accepts a comma separated origin list', () => {
  assert.deepEqual(parseCorsOrigins('http://a, http://b'), ['http://a', 'http://b'])
})

test('CORS wildcard is rejected when credentials are enabled', () => {
  assert.throws(() => parseCorsOrigins('*'), /wildcard/i)
})

test('rate limit uses the safe default without configuration', () => {
  assert.deepEqual(rateLimitConfig(undefined), { windowMs: 900000, max: 100 })
})

test('rate limit parses window and maximum from configuration', () => {
  assert.deepEqual(rateLimitConfig('60000:5'), { windowMs: 60000, max: 5 })
})

test('print limiter shares one bucket per authenticated user', () => {
  const firstIp = printRateLimitKey({ user: { id: 'u1' }, ip: '127.0.0.1' })
  const secondIp = printRateLimitKey({ user: { id: 'u1' }, ip: '10.0.0.1' })
  const otherUser = printRateLimitKey({ user: { id: 'u2' }, ip: '127.0.0.1' })
  const anonymous = printRateLimitKey({ ip: '127.0.0.1' })

  assert.equal(firstIp, secondIp)
  assert.notEqual(firstIp, otherUser)
  assert.notEqual(firstIp, anonymous)
})

test('login limiter shares one bucket across rotated identifiers', () => {
  const alpha = loginRateLimitKey({ ip: '127.0.0.1', body: { identifier: 'alpha' } })
  const beta = loginRateLimitKey({ ip: '127.0.0.1', body: { identifier: 'beta' } })
  const missing = loginRateLimitKey({ ip: '127.0.0.1' })
  const otherIp = loginRateLimitKey({ ip: '10.0.0.1', body: { identifier: 'alpha' } })

  assert.equal(alpha, beta)
  assert.equal(alpha, missing)
  assert.notEqual(alpha, otherIp)
})
