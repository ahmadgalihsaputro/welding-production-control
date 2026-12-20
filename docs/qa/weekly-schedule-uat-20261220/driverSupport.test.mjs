import assert from 'node:assert/strict'
import { test } from 'node:test'

const support = await import('./driverSupport.mjs').catch(() => undefined)

test('UAT fixture writes require the exact approved loopback database identity', () => {
  assert.equal(typeof support?.assertApprovedUatIdentity, 'function')
  assert.doesNotThrow(() => support.assertApprovedUatIdentity({
    database: 'wpc_test_20261220_remediation',
    schema: 'public',
    address: '127.0.0.1',
    port: 5433,
  }))

  for (const identity of [
    { database: 'wpc_test_other', schema: 'public', address: '127.0.0.1', port: 5433 },
    { database: 'wpc_test_20261220_remediation', schema: 'private', address: '127.0.0.1', port: 5433 },
    { database: 'wpc_test_20261220_remediation', schema: 'public', address: '10.0.0.2', port: 5433 },
    { database: 'wpc_test_20261220_remediation', schema: 'public', address: '127.0.0.1', port: 5432 },
  ]) {
    assert.throws(() => support.assertApprovedUatIdentity(identity), /identity/i)
  }
})
