import assert from 'node:assert/strict'
import { test } from 'node:test'

const { captureInputSnapshot } = await import('../src/lib/scannerInputSnapshot.js')

class FakeInput {
  current: string
  selectionStart: number | null
  selectionEnd: number | null
  events: string[] = []

  constructor(value: string) {
    this.current = value
    this.selectionStart = value.length
    this.selectionEnd = value.length
  }

  get value(): string {
    return this.current
  }

  set value(next: string) {
    this.current = next
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start
    this.selectionEnd = end
  }

  dispatchEvent(event: Event): boolean {
    this.events.push(event.type)
    return true
  }
}

test('snapshot restores controlled input value, input event, and selection', () => {
  const input = new FakeInput('')
  input.selectionStart = 0
  input.selectionEnd = 0
  const snapshot = captureInputSnapshot(input)
  assert.ok(snapshot)

  input.value = 'SCN'
  input.selectionStart = 3
  input.selectionEnd = 3
  snapshot!.restore()

  assert.equal(input.value, '')
  assert.deepEqual(input.events, ['input'])
  assert.equal(input.selectionStart, 0)
  assert.equal(input.selectionEnd, 0)
})

test('non-input element has no snapshot', () => {
  assert.equal(captureInputSnapshot({}), null)
  assert.equal(captureInputSnapshot(null), null)
})
