import assert from 'node:assert/strict'
import { test } from 'node:test'

const {
  clearScannerDiagnostics,
  getScannerDiagnostics,
  recordScannerApi,
  recordScannerCapture,
  recordScannerKey,
  subscribeScannerDiagnostics,
} = await import('../src/lib/scannerDiagnostics.js')

test('diagnostics keep the newest keys, notify listeners, and clear', () => {
  let notified = 0
  const unsubscribe = subscribeScannerDiagnostics(() => {
    notified += 1
  })

  for (let index = 0; index < 45; index += 1) {
    recordScannerKey({ key: 'a', gapMs: index, decision: 'buffered', reason: '', bufferLength: index })
  }
  recordScannerCapture('SCN-5D334485|75114W000P')
  recordScannerApi({ ok: false, message: 'Scanner tidak aktif.' })

  const snapshot = getScannerDiagnostics()
  assert.equal(snapshot.keys.length, 40)
  assert.equal(snapshot.keys[0].gapMs, 44)
  assert.equal(snapshot.captured, 'SCN-5D334485|75114W000P')
  assert.equal(snapshot.lastApi?.message, 'Scanner tidak aktif.')
  assert.ok(notified > 0)

  clearScannerDiagnostics()
  assert.deepEqual(getScannerDiagnostics(), { keys: [], lastApi: null, captured: null })
  unsubscribe()
})
