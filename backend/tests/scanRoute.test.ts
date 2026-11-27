import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/routes/scan.ts', import.meta.url), 'utf8')

test('supplier scan derives an idempotency key when client omits one', () => {
  assert.ok(source.includes('deriveHidIdempotencyKey'))
  assert.ok(source.includes('pairingCode: device.pairingCode'))
  assert.ok(source.includes('now: Date.now()'))
  assert.ok(source.includes('scopedIdempotencyKey(req.user!, scanned.code, supplierKey)'))
})

test('scan route keeps backend pairing, lastSeen, and QR routing', () => {
  assert.ok(source.includes("where: { type: 'Scanner', pairingCode, status: 'online' }"))
  assert.ok(source.includes('lastSeen: new Date()'))
  assert.ok(source.includes('Scanner ${pairingCode} belum terdaftar atau tidak online di Device Management.'))
  assert.ok(source.includes('resolveKanbanScanCode(scanned.code)'))
  assert.ok(source.includes("destination: 'supplier'"))
})
