import assert from 'node:assert/strict'
import { test } from 'node:test'

test('keeps the normal API proxy default and supports an isolated UAT override', async () => {
  const { getApiProxyTarget } = await import('../vite.config.js')
  assert.equal(getApiProxyTarget(''), 'http://127.0.0.1:4000')
  assert.equal(getApiProxyTarget('http://127.0.0.1:4001'), 'http://127.0.0.1:4001')
})
