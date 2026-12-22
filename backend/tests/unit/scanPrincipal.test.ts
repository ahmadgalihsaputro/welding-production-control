import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authorizeScanPrincipal,
  deriveScanSource,
  normalizePairingCode,
  selectPairingCode,
  type ScanDevicePrincipal,
} from '../../src/shared/scanPrincipal.js'

test('normalizes pairing code', () => {
  assert.equal(normalizePairingCode(' scn-d5885f64 '), 'SCN-D5885F64')
  assert.equal(normalizePairingCode('   '), null)
})

test('rejects prefix and body conflict', () => {
  const result = selectPairingCode('SCN-D5885F64', 'SCN-F5C46105')
  assert.deepEqual(result, {
    ok: false,
    status: 400,
    message: 'Pairing code pada prefix berbeda dengan pairing code di body.',
  })
})

test('accepts matching prefix and body after normalization', () => {
  assert.deepEqual(selectPairingCode(' scn-d5885f64 ', 'SCN-D5885F64'), {
    ok: true,
    code: 'SCN-D5885F64',
  })
})

test('selects one source and reports no pairing as null', () => {
  assert.deepEqual(selectPairingCode(null, 'SCN-D5885F64'), {
    ok: true,
    code: 'SCN-D5885F64',
  })
  assert.deepEqual(selectPairingCode('SCN-D5885F64', null), {
    ok: true,
    code: 'SCN-D5885F64',
  })
  assert.deepEqual(selectPairingCode(null, null), { ok: true, code: null })
})

test('derives source from transport, not client claim', () => {
  assert.equal(deriveScanSource(false, false), 'wireless')
  assert.equal(deriveScanSource(true, true), 'hid')
  assert.equal(deriveScanSource(true, false), 'manual')
})

test('device principal authorizes every QR destination but user roles stay scoped', () => {
  const device: ScanDevicePrincipal = {
    kind: 'device',
    id: 'device-1',
    name: 'Scanner HP',
    pairingCode: 'SCN-D5885F64',
    scannerDeviceId: 'device-1',
    source: 'wireless',
  }
  assert.equal(authorizeScanPrincipal(device, 'Assy').ok, true)
  assert.equal(authorizeScanPrincipal(device, 'Sub_Assy').ok, true)
  assert.equal(authorizeScanPrincipal(device, null).ok, true)
})
