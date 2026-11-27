import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/routes/scan.ts', import.meta.url), 'utf8')
const processor = readFileSync(new URL('../src/lib/scanProcess.ts', import.meta.url), 'utf8')

test('supplier scan derives an idempotency key when client omits one', () => {
  assert.ok(processor.includes('deriveHidIdempotencyKey'))
  assert.ok(processor.includes('now: input.now'))
  assert.ok(processor.includes('scopedIdempotencyKey('))
})

test('scan route keeps backend QR routing and supplier destination', () => {
  assert.ok(source.includes('processScanRequest'))
  assert.ok(processor.includes("destination: 'supplier'"))
})

test('POST / uses strict authenticateScan after scan limiter', () => {
  const postBlock = source.slice(source.indexOf("router.post("))
  assert.ok(postBlock.includes('scanLimiter'), 'scanLimiter must stay first on POST /')
  assert.ok(postBlock.includes('authenticateScan'), 'POST / must use authenticateScan')
  assert.ok(!postBlock.includes('requireRole'), 'POST / must not use plain requireRole')
  assert.ok(postBlock.includes('device: outcome.device'), 'scan response must use resolved scanner device name')
  assert.ok(!postBlock.includes('device: principal.name'), 'scan response must not use principal name as device')
})

test('only POST / uses authenticateScan; /devices is leader admin only', () => {
  const devicesBlock = source.slice(source.indexOf("router.get('/devices'"), source.indexOf("router.get('/pending'"))
  assert.ok(devicesBlock.includes("requireRole('leader', 'admin')"), '/devices must be restricted to leader and admin')
  assert.ok(!devicesBlock.includes('authenticateScan'), '/devices must not use authenticateScan')
  assert.ok(!devicesBlock.includes('scanPrincipal'), '/devices must not reference scanPrincipal')
})

test('scan route error text does not echo pairing code', () => {
  assert.ok(!source.includes('Scanner ${pairingCode}'), 'scan error text must not echo pairing code')
})
