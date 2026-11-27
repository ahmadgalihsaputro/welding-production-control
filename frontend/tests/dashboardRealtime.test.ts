import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const dashboardSource = readFileSync(new URL('../src/pages/dashboard/DashboardPage.tsx', import.meta.url), 'utf8')
const navigationSource = readFileSync(new URL('../src/data/navigation.ts', import.meta.url), 'utf8')
const inventoryApiSource = readFileSync(new URL('../src/lib/inventoryApi.ts', import.meta.url), 'utf8')
const scanStreamSource = readFileSync(new URL('../src/lib/scanStream.ts', import.meta.url), 'utf8')
const scanQueueStatusSource = readFileSync(new URL('../src/components/dashboard/ScanQueueStatus.tsx', import.meta.url), 'utf8')

function scanStreamEffect(source: string): string {
  const streamStart = source.indexOf('const closeScanStream = openScanStream')
  if (streamStart < 0) return ''
  const effectStart = source.lastIndexOf('useEffect', streamStart)
  const effectEnd = source.indexOf('}, [])', streamStart)
  if (effectStart < 0 || effectEnd < 0) return ''
  return source.slice(effectStart, effectEnd + '}, [])'.length)
}

test('DashboardPage imports openScanStream', () => {
  assert.ok(dashboardSource.includes('openScanStream'))
})

test('DashboardPage imports getScanPending', () => {
  assert.ok(dashboardSource.includes('getScanPending'))
  assert.ok(/from\s+['"][^'"]*inventoryApi['"]/.test(dashboardSource))
})

test('DashboardPage renders ScanQueueStatus', () => {
  assert.ok(dashboardSource.includes('<ScanQueueStatus'))
})

test('navigation does not contain scanner simulator path', () => {
  assert.ok(!navigationSource.includes('simulator'))
  assert.ok(!navigationSource.includes('scanner-simulator'))
})

test('scan stream opens on mount closes on unmount and does not navigate to queue routes', () => {
  const effect = scanStreamEffect(dashboardSource)

  assert.ok(effect.includes('openScanStream'))
  assert.ok(effect.includes('return closeScanStream'))
  assert.ok(!effect.includes('navigate'))
  assert.ok(!effect.includes('queuePath'))
  assert.ok(!effect.includes('/production/'))
  assert.ok(!effect.includes('/material/'))
})

test('scan stream frames are applied through reducer actions', () => {
  assert.ok(dashboardSource.includes('useReducer'))
  assert.ok(dashboardSource.includes('applyScanSnapshot'))
  assert.ok(dashboardSource.includes('applyScanEvent'))
})

test('getScanPending is called after each accepted scan frame', () => {
  const effect = scanStreamEffect(dashboardSource)

  assert.ok(effect.includes('getScanPending()'))
  assert.ok(effect.includes('applyScanEvent'))
})

test('ScanQueueStatus renders counts latest part and no navigation', () => {
  assert.ok(scanQueueStatusSource.includes('pending.assy') || scanQueueStatusSource.includes('pending?.assy'))
  assert.ok(scanQueueStatusSource.includes('pending.subAssy') || scanQueueStatusSource.includes('pending?.subAssy'))
  assert.ok(scanQueueStatusSource.includes('pending.supplier') || scanQueueStatusSource.includes('pending?.supplier'))
  assert.ok(scanQueueStatusSource.includes('latest'))
  assert.ok(scanQueueStatusSource.includes('partNumber'))
  assert.ok(!scanQueueStatusSource.includes('useNavigate'))
  assert.ok(!scanQueueStatusSource.includes('<a'))
  assert.ok(!scanQueueStatusSource.includes('Link'))
  assert.ok(!scanQueueStatusSource.includes('navigate'))
})

test('getScanPending is backed by /scan/pending', () => {
  assert.ok(inventoryApiSource.includes('getScanPending'))
  assert.ok(inventoryApiSource.includes('/scan/pending'))
})

test('stream uses user bearer token only and no device credential in browser', () => {
  assert.ok(scanStreamSource.includes('Bearer'))
  assert.ok(scanStreamSource.includes('getToken'))
  assert.ok(!scanStreamSource.includes('pairingCode'))
  assert.ok(!dashboardSource.includes('pairingCode'))
})
