import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HidScanKeyEvent } from '../src/lib/scannerHid.js'

const { createHidScanner } = await import('../src/lib/scannerHid.js')

let preventCount = 0
let stopCount = 0

function key(value: string, overrides: Partial<HidScanKeyEvent> = {}) {
  return {
    key: value,
    preventDefault() {
      preventCount += 1
    },
    stopPropagation() {
      stopCount += 1
    },
    ...overrides,
  } satisfies HidScanKeyEvent
}

test('fast prefix and Enter emits one scan', () => {
  preventCount = 0
  stopCount = 0
  const scans: string[] = []
  const starts: string[] = []
  const ends: boolean[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => starts.push('start'),
    onCandidateEnd: (committed) => ends.push(committed),
  })

  for (const character of 'SCN-D5885F64|PN-') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, ['SCN-D5885F64|PN-'])
  assert.deepEqual(starts, ['start'])
  assert.deepEqual(ends, [true])
  assert.ok(preventCount > 0)
  assert.ok(stopCount > 0)
})

test('reported Code To PC payload scans at emulator speed with Shift keydowns', () => {
  preventCount = 0
  stopCount = 0
  let now = 1000
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => now,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  // Android keyboard emulation types slower than a HID scanner and presses
  // Shift around uppercase and pipe characters.
  for (const character of 'SCN-5D334485|75114W000P') {
    scanner.handleKeyDown(key('Shift'))
    now += 2
    scanner.handleKeyDown(key(character))
    now += 148
  }
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, ['SCN-5D334485|75114W000P'])
  assert.ok(preventCount > 0)
  assert.ok(stopCount > 0)
})

test('pairing prefix accepts Tab as the scanner suffix', () => {
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  for (const character of 'SCN-5D334485|75114W000P') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Tab'))

  assert.deepEqual(scans, ['SCN-5D334485|75114W000P'])
})

test('Enter without prefix does not scan', () => {
  preventCount = 0
  stopCount = 0
  const starts: string[] = []
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => starts.push('start'),
    onCandidateEnd: () => {},
  })

  for (const character of 'PN-1') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, [])
  // A short plain code is still a candidate (it snapshots the focused input), but it is not committed.
  assert.deepEqual(starts, ['start'])
})

test('IME and modifier events are ignored', () => {
  preventCount = 0
  stopCount = 0
  const imeScans: string[] = []
  const imeScanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => imeScans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })
  for (const character of 'SCN-D5885F64|PN-') {
    imeScanner.handleKeyDown(key(character, character === '5' ? { isComposing: true } : {}))
  }
  imeScanner.handleKeyDown(key('Enter'))

  const modifierScans: string[] = []
  const modifierScanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => modifierScans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })
  for (const character of 'SCN-D5885F64|PN-') {
    modifierScanner.handleKeyDown(key(character, character === 'F' ? { ctrlKey: true } : {}))
  }
  modifierScanner.handleKeyDown(key('Enter'))

  assert.deepEqual(imeScans, [])
  assert.deepEqual(modifierScans, [])
})

test('idle resets candidate', () => {
  preventCount = 0
  stopCount = 0
  let now = 1000
  const scans: string[] = []
  const ends: boolean[] = []
  const scanner = createHidScanner({
    now: () => now,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: (committed) => ends.push(committed),
  })

  for (const character of 'SCN') {
    scanner.handleKeyDown(key(character))
    now += 1
  }
  now = 2000
  for (const character of 'D5|PN-1') {
    scanner.handleKeyDown(key(character))
    now += 1
  }
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, [])
  assert.ok(ends.includes(false))
})

test('aborted candidate reports false', () => {
  preventCount = 0
  stopCount = 0
  const scans: string[] = []
  const ends: boolean[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: (committed) => ends.push(committed),
  })

  for (const character of 'SCN') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Escape'))

  assert.deepEqual(scans, [])
  assert.deepEqual(ends, [false])
})

test('non-viable continuation discards candidate', () => {
  preventCount = 0
  stopCount = 0
  const scans: string[] = []
  const ends: boolean[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: (committed) => ends.push(committed),
  })

  for (const character of 'SCN') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('x'))
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, [])
  assert.deepEqual(ends, [false])
})

test('prefix completion restores snapshot before payload is buffered', () => {
  preventCount = 0
  stopCount = 0
  const events: string[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: () => events.push('scan'),
    onCandidateStart: () => events.push('start'),
    onCandidateEnd: (committed) => events.push(committed ? 'restore' : 'discard'),
  })

  for (const character of 'SCN') scanner.handleKeyDown(key(character))
  assert.deepEqual(events, ['start'])
  // Fast burst characters are swallowed before prefix completion; the first key cannot be known yet.
  assert.equal(preventCount, 2)

  scanner.handleKeyDown(key('-'))
  assert.deepEqual(events, ['start', 'restore'])
  assert.equal(preventCount, 4)

  for (const character of 'D5885F64|PN-') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))
  assert.deepEqual(events, ['start', 'restore', 'scan'])
})

test('repeated Enter after a valid scan is suppressed', () => {
  preventCount = 0
  stopCount = 0
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  for (const character of 'SCN-D5885F64|PN-') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))
  const stopAfterFirstEnter = stopCount
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, ['SCN-D5885F64|PN-'])
  assert.equal(stopCount, stopAfterFirstEnter + 1)
  assert.ok(preventCount >= 2)
})

test('held Enter with repeat flag stays suppressed after the short window', () => {
  preventCount = 0
  stopCount = 0
  let now = 1000
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => now,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  for (const character of 'SCN-D5885F64|PN-') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))
  now = 2000
  const stopAfterFirstEnter = stopCount
  scanner.handleKeyDown(key('Enter', { repeat: true }))

  assert.deepEqual(scans, ['SCN-D5885F64|PN-'])
  assert.equal(stopCount, stopAfterFirstEnter + 1)
})

test('fast JSON QR and Enter emits one scan', () => {
  preventCount = 0
  stopCount = 0
  const scans: string[] = []
  const ends: boolean[] = []
  const payload = '{"version":1,"kanbanId":"KANBAN-12345","partNumber":"5220BA42"}'
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: (committed) => ends.push(committed),
  })

  for (const character of payload) scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, [payload])
  assert.deepEqual(ends, [true])
  assert.ok(preventCount > 0)
  assert.ok(stopCount > 0)
})

test('slow JSON characters do not scan', () => {
  preventCount = 0
  stopCount = 0
  let now = 1000
  const scans: string[] = []
  const payload = '{"version":1,"kanbanId":"KANBAN-12345"}'
  const scanner = createHidScanner({
    now: () => now,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  for (const character of payload) {
    scanner.handleKeyDown(key(character))
    now += 60
  }
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, [])
})

test('fast plain part-number QR and Enter emits one scan', () => {
  preventCount = 0
  stopCount = 0
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  for (const character of '5220BA42') scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, ['5220BA42'])
  assert.ok(preventCount > 0)
})

test('slow plain part-number typing does not scan', () => {
  let now = 1000
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => now,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })

  for (const character of '5220BA42') {
    scanner.handleKeyDown(key(character))
    now += 60
  }
  scanner.handleKeyDown(key('Enter'))

  assert.deepEqual(scans, [])
})

test('interleaved HID bursts from two keyboards fuse into one invalid code', () => {
  // Two physical keyboards on one PC have no device identity. Interleaved
  // characters cannot be separated, so the fused code is not either card.
  // The backend rejects it because it is not a registered part number.
  const scans: string[] = []
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })
  const a = '5220BA42'
  const b = '75114W000P'
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (a[index]) scanner.handleKeyDown(key(a[index]))
    if (b[index]) scanner.handleKeyDown(key(b[index]))
  }
  scanner.handleKeyDown(key('Enter'))

  assert.equal(scans.length, 1)
  assert.notEqual(scans[0], a)
  assert.notEqual(scans[0], b)
})
