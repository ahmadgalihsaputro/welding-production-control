import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFixtureScope } from '../helpers/fixtureScope.js'


const { splitScanCode, getKanbanPartType, scopedIdempotencyKey, createProductionScanRequest } = await import('../../src/shared/scan.js')

const actor = { id: 'user-1', name: 'Andi', kind: 'user' as const }
const invalidPayloadPart = `${createFixtureScope('SCAN-INVALID').prefix}PART`

test('prefix pairing code dipisahkan dari barcode', () => {
  assert.deepEqual(splitScanCode('SCN-DEMO001|4650C745'), {
    deviceCode: 'SCN-DEMO001',
    code: '4650C745',
  })
  assert.deepEqual(splitScanCode('  SCN-DEMO001 | 4650C745 '), {
    deviceCode: 'SCN-DEMO001',
    code: '4650C745',
  })
})

test('barcode tanpa prefix tetap diterima', () => {
  assert.deepEqual(splitScanCode(' 4650C745 '), { code: '4650C745' })
  assert.deepEqual(splitScanCode('scn-demo001|4650C745'), { code: 'scn-demo001|4650C745' })
})

test('jenis part dibaca hanya dari payload kanban', () => {
  for (const partType of ['Assy', 'Sub_Assy', 'Press_Part', 'Child_Part', 'Bolt', 'Nut']) {
    assert.equal(getKanbanPartType(JSON.stringify({ partType })), partType)
  }
  assert.equal(getKanbanPartType('4650C745'), null)
})

test('idempotency key is scoped to user id and scanned code', () => {
  const andi = { id: 'user-1', name: 'Andi' }
  const otherAndi = { id: 'user-2', name: 'Andi' }
  const budi = { id: 'user-1', name: 'Budi' }
  const key = scopedIdempotencyKey(andi, ' P-1 ', 'retry-12345678')
  assert.equal(key, scopedIdempotencyKey(budi, 'P-1', 'retry-12345678'))
  assert.notEqual(key, scopedIdempotencyKey(otherAndi, 'P-1', 'retry-12345678'))
  assert.notEqual(key, scopedIdempotencyKey(andi, 'P-2', 'retry-12345678'))
  assert.ok(key.length <= 128)
})

test('kanban payload without kanbanId is rejected', async () => {
  const payload = JSON.stringify({ version: 1, partNumber: invalidPayloadPart, model: 'M1', line: 'L1', qty: 1, operator: 'O', shift: 1, storeLocation: 'S', kanbanType: 'KD', partType: 'Assy', process: 'W', nextProcess: 'N' })
  const result = await createProductionScanRequest(payload, actor)
  assert.equal(result.ok, false)
  assert.equal(result.status, 422)
  assert.match(result.message, /kanbanId/)
})

test('preview kanban is rejected by production scan', async () => {
  const payload = JSON.stringify({ version: 1, preview: true, kanbanId: 'preview-kanban-0001', partNumber: invalidPayloadPart, model: 'M1', line: 'L1', qty: 1, operator: 'O', shift: 1, storeLocation: 'S', kanbanType: 'KD', partType: 'Assy', process: 'W', nextProcess: 'N' })
  const result = await createProductionScanRequest(payload, actor)
  assert.equal(result.ok, false)
  assert.equal(result.status, 422)
  assert.match(result.message, /preview/i)
})

for (const preview of [false, 'true', null]) {
  test(`preview flag present as ${JSON.stringify(preview)} is rejected`, async () => {
    const payload = JSON.stringify({ version: 1, preview, kanbanId: 'preview-kanban-0001', partNumber: invalidPayloadPart, model: 'M1', line: 'L1', qty: 1, operator: 'O', shift: 1, storeLocation: 'S', kanbanType: 'KD', partType: 'Assy', process: 'W', nextProcess: 'N' })
    const result = await createProductionScanRequest(payload, actor)
    assert.equal(result.ok, false)
    assert.equal(result.status, 422)
    assert.match(result.message, /preview/i)
  })
}
