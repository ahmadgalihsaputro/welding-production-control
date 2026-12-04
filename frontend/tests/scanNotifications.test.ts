import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canShowScanNotification,
  describeScanNotification,
  mergeScanNotification,
  scanNotificationId,
  toScanNotification,
  MAX_SCAN_NOTIFICATIONS,
} from '../src/lib/scanNotifications'

test('only Admin and Leader receive scan notifications', () => {
  assert.equal(canShowScanNotification('admin'), true)
  assert.equal(canShowScanNotification('leader'), true)
  assert.equal(canShowScanNotification('operator_assy'), false)
  assert.equal(canShowScanNotification('management'), false)
  assert.equal(canShowScanNotification(undefined), false)
})

test('collect notifications carry scan shift, target shift and date', () => {
  assert.equal(
    describeScanNotification({
      destination: 'assy',
      partNumber: 'PN-1',
      line: 'Robot G',
      sourceShift: 1,
      targetShift: 2,
      collectDate: '2026-12-04',
    }),
    'PN PN-1 · Robot G · Scan Shift 1 → Produksi Shift 2 · 2026-12-04',
  )
  assert.equal(
    describeScanNotification({ destination: 'supplier', partNumber: 'PN-2' }),
    'PN PN-2 masuk antrean Supplier',
  )
  assert.equal(describeScanNotification({ destination: 'unknown', partNumber: 'PN-3' }), null)
})

test('scan notification dedupe uses a stable id, never part number alone', () => {
  assert.equal(scanNotificationId({ requestCode: 'SCAN-1', partNumber: 'PN-1' }), 'scan:SCAN-1')
  assert.equal(scanNotificationId({ queueItemId: 'QI-1', partNumber: 'PN-1' }), 'scan:QI-1')
  assert.equal(scanNotificationId({ partNumber: 'PN-1', destination: 'assy' }), null)
  assert.equal(scanNotificationId({}), null)
})

test('notification merge keeps newest first, dedupes and caps storage', () => {
  const first = toScanNotification({
    destination: 'assy',
    partNumber: 'PN-1',
    requestCode: 'SCAN-1',
    at: '2026-12-04T01:00:00.000Z',
  })
  assert.ok(first)
  const merged = mergeScanNotification([first], {
    destination: 'assy',
    partNumber: 'PN-1',
    requestCode: 'SCAN-1',
    at: '2026-12-04T01:01:00.000Z',
  })
  assert.equal(merged.length, 1)
  assert.equal(merged[0].at, '2026-12-04T01:01:00.000Z')

  let list = merged
  for (let index = 0; index < MAX_SCAN_NOTIFICATIONS + 5; index += 1) {
    list = mergeScanNotification(list, {
      destination: 'assy',
      partNumber: 'PN-1',
      requestCode: `SCAN-${index + 2}`,
    })
  }
  assert.equal(list.length, MAX_SCAN_NOTIFICATIONS)
})
