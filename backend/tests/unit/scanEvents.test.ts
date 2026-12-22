import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  canReceiveQueueEvent,
  canReceiveScanEvent,
  createQueueEventBus,
  createScanEventBus,
  encodeSseFrame,
  publishQueueEvent,
  publishScanEvent,
  queueEventBus,
  queueEventCategory,
  scanEventBus,
  type QueueEvent,
  type ScanEvent,
} from '../../src/shared/scanEvents.js'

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

function makeQueueEvent(overrides: Partial<QueueEvent> = {}): QueueEvent {
  return {
    kind: 'created',
    id: 'Q-1',
    queueType: 'Assy',
    partNumber: 'ASSY-1',
    line: 'Robot G',
    targetShift: 1,
    targetDate: '2026-12-03',
    at: '2026-12-03T00:00:00.000Z',
    ...overrides,
  }
}

test('queue bus fans out and queue type maps to SSE category', () => {
  const bus = createQueueEventBus()
  const seen: QueueEvent[] = []
  const off = bus.subscribe((event) => seen.push(event))
  const event = makeQueueEvent()
  try {
    bus.publish(event)
    assert.deepEqual(seen, [event])
    assert.equal(queueEventCategory('Sub_Assy'), 'Sub_Assy')
    assert.equal(queueEventCategory('Supplier'), 'Supplier')
    assert.equal(queueEventCategory('Press_Part'), 'Part')
  } finally {
    off()
  }
})

test('throwing queue subscriber does not make publishQueueEvent throw', () => {
  const off = queueEventBus.subscribe(() => {
    throw new Error('listener boom')
  })
  try {
    assert.doesNotThrow(() => publishQueueEvent(makeQueueEvent()))
  } finally {
    off()
  }
})

test('queue events reach only authorized sessions', () => {
  const assyOperator = {
    role: 'operator_assy',
    line: 'Robot G',
    areas: [{ line: 'Robot G', type: 'Assy', partNumbers: [] }],
  }
  const otherOperator = {
    role: 'operator_sub_assy',
    line: 'Robot G',
    areas: [{ line: 'Robot G', type: 'Sub_Assy', partNumbers: [] }],
  }
  const leader = { role: 'leader', line: 'Robot G', areas: [] }
  const assyEvent = makeQueueEvent()
  const subAssyEvent = makeQueueEvent({ queueType: 'Sub_Assy' })

  assert.equal(canReceiveQueueEvent(assyOperator, assyEvent), true)
  assert.equal(canReceiveQueueEvent(assyOperator, subAssyEvent), false)
  assert.equal(canReceiveQueueEvent(otherOperator, assyEvent), false)
  assert.equal(canReceiveQueueEvent(leader, assyEvent), true)
  assert.equal(canReceiveQueueEvent(leader, makeQueueEvent({ line: 'Robot H' })), false)
  assert.equal(canReceiveQueueEvent(leader, makeQueueEvent({ line: null })), true)
  assert.equal(canReceiveQueueEvent({ role: 'management', line: '', areas: [] }, subAssyEvent), true)
})

test('scan notices are delivered only to Admin and Leader', () => {
  assert.equal(canReceiveScanEvent('admin'), true)
  assert.equal(canReceiveScanEvent('leader'), true)
  assert.equal(canReceiveScanEvent('management'), false)
  assert.equal(canReceiveScanEvent('operator_assy'), false)
})
