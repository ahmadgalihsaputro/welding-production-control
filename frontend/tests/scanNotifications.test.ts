import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canShowScanNotification,
  describeScanNotification,
  mergeScanNotifications,
  scanNotificationId,
} from '../src/lib/scanNotifications'

test('only Admin and Leader receive scan notifications', () => {
  assert.equal(canShowScanNotification('admin'), true)
  assert.equal(canShowScanNotification('leader'), true)
  assert.equal(canShowScanNotification('operator_assy'), false)
  assert.equal(canShowScanNotification('management'), false)
  assert.equal(canShowScanNotification(undefined), false)
})

test('collect and supply notifications carry the scanned details', () => {
  assert.equal(
    describeScanNotification({
      destination: 'assy',
      partNumber: 'PN-1',
      line: 'Robot G',
      targetShift: 2,
    }),
    'Collect baru: PN PN-1 · Robot G · Target Shift 2',
  )
  assert.equal(
    describeScanNotification({ destination: 'supplier', partNumber: 'PN-2' }),
    'Supply baru: PN PN-2 masuk antrean Supplier',
  )
  assert.equal(describeScanNotification({ destination: 'unknown', partNumber: 'PN-3' }), null)
})

test('stable ids dedupe replayed events', () => {
  assert.equal(scanNotificationId({ requestCode: 'REQ-1', partNumber: 'PN-1' }), 'REQ-1')
  assert.equal(
    scanNotificationId({ partNumber: 'PN-1', destination: 'assy', targetShift: 1 }),
    scanNotificationId({ partNumber: 'PN-1', destination: 'assy', targetShift: 1 }),
  )
  assert.equal(scanNotificationId({}), null)
})

test('bursts merge into one summary toast', () => {
  assert.equal(mergeScanNotifications([]), null)
  assert.equal(mergeScanNotifications(['one']), 'one')
  assert.equal(mergeScanNotifications(['one', 'two', 'three']), '3 scan baru masuk antrean')
})
