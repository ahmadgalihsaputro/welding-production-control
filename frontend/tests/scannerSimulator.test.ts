import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const simulatorApiSource = readFileSync(
  new URL('../src/lib/scannerSimulatorApi.ts', import.meta.url),
  'utf8',
)
const barcodeDetectorSource = readFileSync(
  new URL('../src/lib/barcodeDetector.ts', import.meta.url),
  'utf8',
)
const simulatorPageSource = readFileSync(
  new URL('../src/pages/tools/ScannerSimulatorPage.tsx', import.meta.url),
  'utf8',
)
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const navigationSource = readFileSync(new URL('../src/data/navigation.ts', import.meta.url), 'utf8')

const { buildSimulatorPayload, postSimulatorScan } = await import('../src/lib/scannerSimulatorApi.js')
const { isBarcodeDetectorSupported, detectQrFromStream } = await import('../src/lib/barcodeDetector.js')

test('simulator payload carries pairing and no JWT', () => {
  assert.deepEqual(buildSimulatorPayload(' scn-d5885f64 ', '5220BA42'), {
    pairingCode: ' scn-d5885f64 ',
    code: '5220BA42',
    source: 'wireless',
  })
})

test('simulator payload preserves pairing and code as typed without normalizing', () => {
  assert.deepEqual(buildSimulatorPayload('scn-d5885f64', ' pn-abc123 '), {
    pairingCode: 'scn-d5885f64',
    code: ' pn-abc123 ',
    source: 'wireless',
  })
})

test('postSimulatorScan posts JSON to /scan without Authorization and parses response', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return new Response(JSON.stringify({ destination: 'production', request: { code: 'PN-1' } }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  try {
    const payload = buildSimulatorPayload('SCN-AAAA1111', 'PN-1')
    const result = await postSimulatorScan(payload, 'http://127.0.0.1:4000/api')
    assert.deepEqual(result, { destination: 'production', request: { code: 'PN-1' } })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'http://127.0.0.1:4000/api/scan')
    assert.equal(calls[0].init?.method, 'POST')
    assert.equal(JSON.parse(String(calls[0].init?.body)).pairingCode, 'SCN-AAAA1111')
    assert.equal(JSON.parse(String(calls[0].init?.body)).code, 'PN-1')
    assert.equal(JSON.parse(String(calls[0].init?.body)).source, 'wireless')
    const headers = new Headers(calls[0].init?.headers)
    assert.equal(headers.get('Content-Type'), 'application/json')
    assert.equal(headers.has('Authorization'), false)
    assert.deepEqual(Object.keys(calls[0].init ?? {}).sort(), ['body', 'headers', 'method'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('postSimulatorScan throws backend message on non-OK', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: 'Scanner tidak terdaftar atau tidak aktif di Device Management.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch
  try {
    await assert.rejects(
      () => postSimulatorScan(buildSimulatorPayload('SCN-AAAA1111', 'PN-1'), '/api'),
      /Scanner tidak terdaftar atau tidak aktif di Device Management\./,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('scannerSimulatorApi does not use getToken or Authorization', () => {
  assert.ok(!simulatorApiSource.includes('getToken'))
  assert.ok(!simulatorApiSource.includes('Authorization'))
})

test('postSimulatorScan defaults apiUrl from VITE_API_URL with /api fallback', () => {
  assert.ok(simulatorApiSource.includes('import.meta.env.VITE_API_URL'))
  assert.ok(simulatorApiSource.includes("?? '/api'"))
})

test('barcodeDetector checks native support and uses no new dependency', () => {
  assert.ok(barcodeDetectorSource.includes("typeof BarcodeDetector !== 'undefined'"))
  assert.ok(!barcodeDetectorSource.includes("from '"))
  assert.equal(typeof isBarcodeDetectorSupported(), 'boolean')
  assert.equal(isBarcodeDetectorSupported(), false)
  assert.equal(typeof detectQrFromStream, 'function')
})

test('ScannerSimulatorPage uses 3000 ms createScanDedupe', () => {
  assert.ok(simulatorPageSource.includes('createScanDedupe'))
  assert.ok(simulatorPageSource.includes('3000'))
})

test('ScannerSimulatorPage displays destination and request.code', () => {
  assert.ok(simulatorPageSource.includes('destination'))
  assert.ok(simulatorPageSource.includes('request.code'))
})

test('ScannerSimulatorPage has pairing input, code input, submit, busy guard, optional camera', () => {
  assert.ok(simulatorPageSource.includes('pairingCode'))
  assert.ok(simulatorPageSource.toLowerCase().includes('pairing'))
  assert.ok(simulatorPageSource.includes('code'))
  assert.ok(simulatorPageSource.toLowerCase().includes('submit') || simulatorPageSource.includes('type="submit"'))
  assert.ok(simulatorPageSource.includes('busy'))
  assert.ok(simulatorPageSource.includes('isBarcodeDetectorSupported'))
  assert.ok(simulatorPageSource.includes('detectQrFromStream'))
})

test('ScannerSimulatorPage never stores pairing in localStorage', () => {
  assert.ok(!simulatorPageSource.includes('localStorage'))
})

test('route /tools/scanner-simulator is outside RequireAuth and before catch-all', () => {
  const routeIndex = appSource.indexOf('/tools/scanner-simulator')
  assert.ok(routeIndex >= 0)
  const requireAuthIndex = appSource.indexOf('<RequireAuth')
  assert.ok(requireAuthIndex >= 0)
  assert.ok(routeIndex < requireAuthIndex)
  const catchAllIndex = appSource.indexOf('path="*"')
  assert.ok(catchAllIndex >= 0)
  assert.ok(routeIndex < catchAllIndex)
})

test('navigation has no scanner simulator entry', () => {
  assert.ok(!navigationSource.includes('/tools/scanner-simulator'))
})
