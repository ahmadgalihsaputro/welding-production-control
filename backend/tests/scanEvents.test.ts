import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createScanEventBus,
  encodeSseFrame,
  publishScanEvent,
  scanEventBus,
  type ScanEvent,
} from '../src/lib/scanEvents.js'

function makeEvent(overrides: Partial<ScanEvent> = {}): ScanEvent {
  return {
    destination: 'assy',
    partNumber: 'ASSY-1',
    requestCode: 'SCAN-1',
    source: 'wireless',
    at: '2026-11-27T00:00:00.000Z',
    ...overrides,
  }
}

test('bus fans out and unsubscribe stops delivery', () => {
  const bus = createScanEventBus()
  const seen: ScanEvent[] = []
  const off = bus.subscribe((event) => seen.push(event))
  const event = makeEvent()
  bus.publish(event)
  assert.deepEqual(seen, [event])
  off()
  bus.publish(event)
  assert.deepEqual(seen, [event])
})

test('SSE frame encodes event name and JSON data', () => {
  const frame = encodeSseFrame('scan', { requestCode: 'SCAN-1' })
  assert.match(frame, /^event: scan\n/)
  assert.match(frame, /data: \{"requestCode":"SCAN-1"\}\n\n$/)
})

test('throwing subscriber does not make publishScanEvent throw', () => {
  const off = scanEventBus.subscribe(() => {
    throw new Error('listener boom')
  })
  try {
    assert.doesNotThrow(() => publishScanEvent(makeEvent()))
  } finally {
    off()
  }
})

test('throwing listener does not block delivery to other listeners', () => {
  const seen: ScanEvent[] = []
  const offThrowing = scanEventBus.subscribe(() => {
    throw new Error('listener boom')
  })
  const offCollecting = scanEventBus.subscribe((event) => seen.push(event))
  const event = makeEvent()
  try {
    assert.doesNotThrow(() => publishScanEvent(event))
    assert.deepEqual(seen, [event])
  } finally {
    offThrowing()
    offCollecting()
  }
})
