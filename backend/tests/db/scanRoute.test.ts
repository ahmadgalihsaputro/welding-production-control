import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../../src/modules/scan/scan.ts', import.meta.url), 'utf8')
const processor = readFileSync(new URL('../../src/modules/scan/scanProcess.ts', import.meta.url), 'utf8')

test('supplier scan derives an idempotency key when client omits one', () => {
  assert.ok(processor.includes('deriveHidIdempotencyKey'))
  assert.ok(processor.includes('now: input.now'))
  assert.ok(processor.includes('scopedIdempotencyKey('))
})

test('scan route keeps backend QR routing and supplier destination', () => {
  assert.ok(source.includes('processScanRequest'))
  assert.ok(processor.includes("destination: 'supplier'"))
})

test('POST / accepts HID source from the authenticated principal', () => {
  const postBlock = source.slice(source.indexOf("router.post("))
  assert.ok(source.includes("source: z.enum(['hid']).optional()"))
  assert.ok(postBlock.includes('source: req.scanPrincipal!.source'))
  assert.ok(postBlock.includes('pairingCode: req.scanPairingCode'))
  assert.ok(!postBlock.includes('req.scanPairingCode!'))
})

test('POST / uses strict authenticateScan after scan limiter', () => {
  const postBlock = source.slice(source.indexOf("router.post("))
  assert.ok(postBlock.includes('scanLimiter'), 'scanLimiter must stay first on POST /')
  assert.ok(postBlock.includes('authenticateScan'), 'POST / must use authenticateScan')
  assert.ok(!postBlock.includes('requireRole'), 'POST / must not use plain requireRole')
  assert.ok(postBlock.includes('device: outcome.device'), 'scan response must use resolved scanner device name')
  assert.ok(!postBlock.includes('device: principal.name'), 'scan response must not use principal name as device')
})

test('only POST / uses authenticateScan; /devices is leader admin only', () => {
  const devicesBlock = source.slice(source.indexOf("router.get('/devices'"), source.indexOf("router.get('/pending'"))
  assert.ok(devicesBlock.includes("requireRole('leader', 'admin')"), '/devices must be restricted to leader and admin')
  assert.ok(!devicesBlock.includes('authenticateScan'), '/devices must not use authenticateScan')
  assert.ok(!devicesBlock.includes('scanPrincipal'), '/devices must not reference scanPrincipal')
})

test('scan route error text does not echo pairing code', () => {
  assert.ok(!source.includes('Scanner ${pairingCode}'), 'scan error text must not echo pairing code')
})

test('/events uses authenticate only and sets SSE headers', () => {
  const eventsBlock = source.slice(source.indexOf("router.get('/events'"), source.indexOf("router.get('/pending'"))
  assert.ok(eventsBlock.includes("router.get('/events', authenticate,"), '/events must use authenticate only')
  assert.ok(!eventsBlock.includes('authenticateScan'), '/events must not use device credential')
  assert.ok(!eventsBlock.includes('jwt.verify'), '/events must not add a JWT fallback')
  assert.ok(eventsBlock.includes('text/event-stream'), '/events must set the SSE content type')
  assert.ok(eventsBlock.includes("'Content-Type'"), '/events must set Content-Type header')
  assert.ok(!eventsBlock.includes('pairingCode'), '/events must not accept pairingCode')
})

test('/events subscribes before snapshot and flushes buffered scans after it', () => {
  const eventsBlock = source.slice(source.indexOf("router.get('/events'"), source.indexOf("router.get('/pending'"))
  const subscribeAt = eventsBlock.indexOf('scanEventBus.subscribe')
  const snapshotAt = eventsBlock.indexOf("encodeSseFrame('snapshot'")
  const flushAt = eventsBlock.indexOf('for (const frame of buffered)')
  assert.ok(subscribeAt > -1, '/events must subscribe to the bus')
  assert.ok(snapshotAt > subscribeAt, '/events must subscribe before writing the snapshot')
  assert.ok(flushAt > snapshotAt, '/events must flush buffered scan events after the snapshot')
  assert.ok(eventsBlock.includes('encodeSseFrame(frame.name, frame.data)'), '/events must stream buffered frames')
  assert.ok(eventsBlock.includes('25_000'), '/events must send a heartbeat every 25 seconds')
  assert.ok(eventsBlock.includes('clearInterval'), '/events must clear the heartbeat timer')
  assert.ok(eventsBlock.includes("req.on('close'"), '/events must clean up on req close')
})

test('/pending uses authoritative scan pending counts', () => {
  const pendingBlock = source.slice(source.indexOf("router.get('/pending'"), source.indexOf('router.post('))
  assert.ok(pendingBlock.includes('getScanPendingCounts'), '/pending must use getScanPendingCounts')
})

test('scan snapshots and pending counts are scoped for operators', () => {
  assert.ok(source.includes("router.get('/pending', authenticate,"), '/pending must require a logged-in user')
  assert.ok(source.includes('operatorQueueWhere'), 'scan scope must reuse the operator area filter')
  assert.ok(source.includes('getScanSnapshot(prisma, scanQueueScope(user))'), 'events snapshot must be scoped')
  assert.ok(
    source.includes('getScanPendingCounts(prisma, scanQueueScope(req.user))'),
    'pending counts must be scoped',
  )
})

test('/events heartbeat write is guarded and cleans up on failure', () => {
  const eventsBlock = source.slice(source.indexOf("router.get('/events'"), source.indexOf("router.get('/pending'"))
  const hbAt = eventsBlock.indexOf('setInterval')
  const hb = eventsBlock.slice(hbAt, eventsBlock.indexOf('25_000', hbAt))
  assert.ok(hb.includes("res.write(': heartbeat\\n\\n')"), 'heartbeat must write : heartbeat')
  assert.ok(hb.includes('try'), 'heartbeat write must be guarded')
  assert.ok(hb.includes('catch'), 'heartbeat write must be guarded')
  assert.ok(hb.includes('clearInterval(heartbeat)'), 'heartbeat failure must clear the interval')
  assert.ok(hb.includes('unsubscribeScan()'), 'heartbeat failure must unsubscribe')
})

test('/events snapshot failure writes SSE error frame and ends without next(error)', () => {
  const eventsBlock = source.slice(source.indexOf("router.get('/events'"), source.indexOf("router.get('/pending'"))
  const catchAt = eventsBlock.lastIndexOf('catch')
  assert.ok(catchAt > -1, '/events must have a snapshot catch')
  const catchBlock = eventsBlock.slice(catchAt)
  assert.ok(catchBlock.includes("encodeSseFrame('error'"), '/events catch must write an SSE error frame')
  assert.ok(catchBlock.includes('Snapshot tidak tersedia.'), '/events catch must use a generic message')
  assert.ok(catchBlock.includes('res.end()'), '/events catch must end the stream')
  assert.ok(!eventsBlock.includes('next(error)'), '/events must not call next(error)')
})
