import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyScanEvent,
  applyScanSnapshot,
  type DashboardScanState,
  type ScanEvent,
} from '../src/lib/dashboardScanState.js'

const oldEvent: ScanEvent = {
  destination: 'assy',
  partNumber: 'PN-OLD',
  requestCode: 'REQ-OLD',
  source: 'wireless',
  at: '2026-11-27T09:00:00.000Z',
}

const newEvent: ScanEvent = {
  destination: 'supplier',
  partNumber: 'PN-NEW',
  requestCode: 'REQ-NEW',
  source: 'wireless',
  at: '2026-11-27T10:00:00.000Z',
}

const emptyState: DashboardScanState = {
  pending: null,
  latest: null,
  seenRequestCodes: [],
}

test('snapshot replaces pending state instead of appending', () => {
  const next = applyScanSnapshot(
    { pending: { assy: 9, subAssy: 9, supplier: 9 }, latest: oldEvent, seenRequestCodes: [] },
    { pending: { assy: 1, subAssy: 2, supplier: 3 }, latest: newEvent },
  )

  assert.deepEqual(next.pending, { assy: 1, subAssy: 2, supplier: 3 })
  assert.equal(next.latest?.requestCode, newEvent.requestCode)
})

test('snapshot resets seen request codes to latest request code when present', () => {
  const withLatest = applyScanSnapshot(emptyState, {
    pending: { assy: 1, subAssy: 2, supplier: 3 },
    latest: newEvent,
  })
  assert.deepEqual(withLatest.seenRequestCodes, [newEvent.requestCode])

  const withoutLatest = applyScanSnapshot(withLatest, {
    pending: { assy: 0, subAssy: 0, supplier: 0 },
    latest: null,
  })
  assert.deepEqual(withoutLatest.seenRequestCodes, [])
  assert.equal(withoutLatest.latest, null)
})

test('duplicate requestCode event is ignored', () => {
  const once = applyScanEvent(emptyState, newEvent)
  const twice = applyScanEvent(once, newEvent)

  assert.deepEqual(twice, once)
  assert.equal(twice, once)
})

test('older event cannot replace newer latest after reconnect', () => {
  const state = applyScanEvent(emptyState, newEvent)
  const replayed = applyScanEvent(state, oldEvent)

  assert.deepEqual(replayed, state)
  assert.equal(replayed, state)
})

test('event with equal timestamp cannot replace latest', () => {
  const state = applyScanEvent(emptyState, newEvent)
  const sameTimeDifferentCode: ScanEvent = { ...oldEvent, at: newEvent.at, requestCode: 'REQ-SAME-TIME' }
  const replayed = applyScanEvent(state, sameTimeDifferentCode)

  assert.deepEqual(replayed, state)
  assert.equal(replayed, state)
})

test('accepted event updates latest appends request code and leaves counts untouched', () => {
  const pending = { assy: 4, subAssy: 5, supplier: 6 }
  const state: DashboardScanState = { pending, latest: oldEvent, seenRequestCodes: [oldEvent.requestCode] }
  const next = applyScanEvent(state, newEvent)

  assert.equal(next.pending, pending)
  assert.deepEqual(next.pending, pending)
  assert.equal(next.latest, newEvent)
  assert.deepEqual(next.seenRequestCodes, [oldEvent.requestCode, newEvent.requestCode])
})
