import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=public'
process.env.JWT_SECRET ??= 'device-pairing-validation-test'

const { normalizeStoredPairingCode } = await import('../src/routes/users.js')

test('normalizeStoredPairingCode trims and uppercases a valid eight-character code', () => {
  assert.equal(normalizeStoredPairingCode(' scn-d5885f64 '), 'SCN-D5885F64')
  assert.equal(normalizeStoredPairingCode('SCN-D5885F64'), 'SCN-D5885F64')
})

test('normalizeStoredPairingCode returns null for nonconforming values', () => {
  assert.equal(normalizeStoredPairingCode('BAD-CODE'), null)
  // Seed row SCN-DEMO001 has a seven-character suffix; readable, not savable.
  assert.equal(normalizeStoredPairingCode('SCN-DEMO001'), null)
  assert.equal(normalizeStoredPairingCode('SCN-D5885F6'), null)
  assert.equal(normalizeStoredPairingCode('SCN-D5885F641'), null)
  assert.equal(normalizeStoredPairingCode('SCN-D5885F6!'), null)
  assert.equal(normalizeStoredPairingCode('D5885F64'), null)
  assert.equal(normalizeStoredPairingCode(''), null)
  assert.equal(normalizeStoredPairingCode('   '), null)
  assert.equal(normalizeStoredPairingCode(null), null)
  assert.equal(normalizeStoredPairingCode(undefined), null)
})

test('users.ts uses the normalizer in saveDevice', () => {
  const usersSource = readFileSync(new URL('../src/routes/users.ts', import.meta.url), 'utf8')
  const saveDeviceStart = usersSource.indexOf('async function saveDevice')
  assert.ok(saveDeviceStart >= 0, 'saveDevice must exist')
  const saveDeviceBody = usersSource.slice(saveDeviceStart, usersSource.indexOf('router.post', saveDeviceStart))
  assert.ok(saveDeviceBody.includes('normalizeStoredPairingCode'), 'saveDevice must call normalizeStoredPairingCode')
})

test('scan.ts /devices restricts full pairing codes to leader and admin', () => {
  const scanSource = readFileSync(new URL('../src/routes/scan.ts', import.meta.url), 'utf8')
  assert.ok(scanSource.includes("router.get('/devices', authenticate, requireRole('leader', 'admin')"))
})
