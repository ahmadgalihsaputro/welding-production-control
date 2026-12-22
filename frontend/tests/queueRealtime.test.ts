import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/contexts/QueueContext.tsx', import.meta.url), 'utf8')

test('queue refreshes on committed queue events and after reconnect', () => {
  assert.ok(source.includes('openScanStream('), 'QueueContext must open the scan stream')
  assert.ok(
    source.includes("frame.name === 'queue' || frame.name === 'ready'"),
    'queue refetch must run on queue events and on every reconnected stream',
  )
})

test('event refetch does not flash the loading state', () => {
  const start = source.indexOf('const refreshQuietly')
  const quiet = source.slice(start, source.indexOf('useEffect', start))
  assert.ok(start > -1 && quiet.includes('loadProductionState()'), 'quiet refetch must reload from the backend')
  assert.ok(
    !quiet.includes('loading: true'),
    'quiet refetch must not set loading, or the queue flashes on every scan',
  )
})

test('operator queue refreshes at Jakarta shift boundaries and on tab return', () => {
  assert.match(source, /nextJakartaShiftBoundary/)
  assert.match(source, /visibilitychange/)
  assert.match(source, /hideActiveScheduledQueueItems/)
  assert.match(source, /isCurrentQueueRefreshRequest/)
  assert.match(source, /refreshRequestRef\.current\+\+/)
  assert.match(source, /refreshQuietly/)
})

test('provider cleanup invalidates responses from the previous user or mount', () => {
  const refreshEffectStart = source.indexOf('useEffect(() => {', source.indexOf('const refreshQuietly'))
  const nextEffectStart = source.indexOf('useEffect(() => {', refreshEffectStart + 1)
  const cleanupStart = source.indexOf('return () => {', refreshEffectStart)
  const cleanup = source.slice(cleanupStart, nextEffectStart)

  assert.match(cleanup, /refreshRequestRef\.current\+\+/)
})
