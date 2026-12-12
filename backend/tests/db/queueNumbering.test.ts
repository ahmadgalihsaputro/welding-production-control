import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { QUEUE_NUMBER_LOCK_SQL, queueOrderPhases } from '../../src/lib/queue.js'

test('queue creation serializes its number under one advisory lock', () => {
  const source = readFileSync(new URL('../../src/lib/queue.ts', import.meta.url), 'utf8')
  const start = source.indexOf('createCollectQueueItem')
  const body = source.slice(start, source.indexOf('return tx.queueItem.create', start))
  assert.ok(body.includes('QUEUE_NUMBER_LOCK_SQL'), 'number creation must take the advisory lock')
  assert.ok(body.includes('$executeRawUnsafe'), 'advisory lock must run inside the transaction')
  assert.ok(
    body.indexOf('$executeRawUnsafe') < body.indexOf('aggregate('),
    'lock must be taken before reading the maximum queue number',
  )
  assert.match(QUEUE_NUMBER_LOCK_SQL, /pg_advisory_xact_lock/)
})

test('manual reorder moves rows through a temporary range first', () => {
  const phases = queueOrderPhases(['a', 'b', 'c'])
  assert.deepEqual(phases.temporary, [
    { id: 'a', no: -1 },
    { id: 'b', no: -2 },
    { id: 'c', no: -3 },
  ])
  assert.deepEqual(phases.final, [
    { id: 'a', no: 1 },
    { id: 'b', no: 2 },
    { id: 'c', no: 3 },
  ])
})

test('manual reorder rejects duplicate ids before writing', () => {
  assert.throws(() => queueOrderPhases(['a', 'a']), /duplikat|duplicate/i)
})

test('queue reorder route applies both phases inside one transaction', () => {
  const source = readFileSync(new URL('../../src/routes/production.ts', import.meta.url), 'utf8')
  const start = source.indexOf("'/queue/order'")
  const route = source.slice(start, source.indexOf("'/queue/:id/cancel'", start))
  assert.ok(route.includes('queueOrderPhases'), 'reorder must use the safe phase helper')
  assert.ok(route.includes('phases.temporary'), 'reorder must clear the old range first')
  assert.ok(route.includes('phases.final'), 'reorder must write the final numbers')
})
