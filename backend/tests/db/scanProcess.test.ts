import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'


const { prisma } = await import('../../src/shared/prisma.js')
const { defaultScanProcessDeps, processScanRequest } = await import('../../src/modules/scan/scanProcess.js')
import { queueEventBus } from '../../src/shared/scanEvents.js'
import type { ScanEvent } from '../../src/shared/scanEvents.js'

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const createdProduction = { ok: true as const, value: { code: 'SCAN-1', partNumber: '5220BA42' } }

const baseInput = {
  principal: {
    kind: 'device',
    id: 'device-1',
    name: 'Scanner HP',
    pairingCode: 'SCN-D5885F64',
    scannerDeviceId: 'device-1',
    source: 'wireless',
  },
  pairingCode: 'SCN-D5885F64',
  rawCode: 'SCN-D5885F64|5220BA42',
  source: 'wireless',
  deviceName: 'Scanner HP',
  now: 1_700_000_000_000,
}

const fakeDeps = {
  updateLastSeen: async (_deviceId: string) => {},
  resolveCode: async (code: string) => ({ code, partType: 'Assy' }),
  authorize: () => ({ ok: true }),
  createProduction: async () => createdProduction,
  createProductionFromPartNumber: async () => createdProduction,
  findSupplierByKey: async () => null,
  createSupplier: async () => ({ ok: true, value: { code: 'SQ-1', partNumber: '5220BA42' } }),
  audit: async (_actor: unknown, _detail: string) => {},
  publish: (_event: ScanEvent) => {},
}

const supplierInput = { ...baseInput, rawCode: '5220BA42' }

test('publishes production event only after create resolves', async () => {
  const published: ScanEvent[] = []
  let resolveCreate!: (value: unknown) => void
  const createPromise = new Promise((resolve) => { resolveCreate = resolve })
  const jsonInput = {
    ...baseInput,
    rawCode: 'SCN-D5885F64|{"version":1,"kanbanId":"KANBAN-12345","partType":"Assy"}',
  }
  const outcomePromise = processScanRequest(jsonInput, {
    ...fakeDeps,
    createProduction: () => createPromise as never,
    publish: (event) => published.push(event),
  })
  await tick()
  assert.equal(published.length, 0)
  resolveCreate(createdProduction)
  const outcome = await outcomePromise
  assert.equal(outcome.ok, true)
  assert.equal(published.length, 1)
  assert.equal(published[0].requestCode, createdProduction.value.code)
})

test('collect scan passes scan time and publishes trace after success', async () => {
  const published: ScanEvent[] = []
  let receivedAt: Date | null = null
  const value = {
    ...createdProduction.value,
    queueItemId: 'QUEUE-1',
    planStatus: 'normal',
    targetShift: 2,
    collectDate: '2026-11-30',
  }
  const outcome = await processScanRequest(baseInput, {
    ...fakeDeps,
    createProductionFromPartNumber: async (_partNumber, _actor, at) => {
      receivedAt = at
      return { ok: true as const, value }
    },
    publish: (event) => published.push(event),
  })
  assert.equal(outcome.ok, true)
  assert.equal(receivedAt?.getTime(), baseInput.now)
  assert.equal(published.length, 1)
  assert.equal(published[0].queueItemId, 'QUEUE-1')
  assert.equal(published[0].planStatus, 'normal')
  assert.equal(published[0].targetShift, 2)
  assert.equal(published[0].collectDate, '2026-11-30')
})

test('stock-only Robot G scan does not publish a queue creation event', async () => {
  const queueEvents: unknown[] = []
  const unsubscribe = queueEventBus.subscribe((event) => queueEvents.push(event))
  try {
    await processScanRequest(baseInput, {
      ...fakeDeps,
      createProductionFromPartNumber: async () => ({
        ok: true as const,
        value: {
          ...createdProduction.value,
          id: 'SCAN-EVENT-1',
          type: 'Assy',
          line: 'Robot G',
          planStatus: 'normal',
          targetShift: 2,
          collectDate: '2026-11-30',
        },
      }),
    })
  } finally {
    unsubscribe()
  }
  assert.deepEqual(queueEvents, [])
})

test('legacy resolution keeps its 422 status and exact message', async () => {
  const legacyMessage = 'Kanban lama tanpa kanbanId. Cetak ulang kanban.'
  let published = 0
  const outcome = await processScanRequest(baseInput, {
    ...fakeDeps,
    resolveCode: async (code) => ({ code, partType: 'Assy', status: 422, error: legacyMessage }),
    publish: () => { published += 1 },
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.status, 422)
  assert.equal(outcome.message, legacyMessage)
  assert.equal(published, 0)
})

test('duplicate production does not publish', async () => {
  const published: ScanEvent[] = []
  const jsonInput = {
    ...baseInput,
    rawCode: 'SCN-D5885F64|{"version":1,"kanbanId":"KANBAN-12345","partType":"Assy"}',
  }
  const outcome = await processScanRequest(jsonInput, {
    ...fakeDeps,
    createProduction: () => ({ ok: false, status: 409, message: 'duplicate' }),
    publish: (event) => published.push(event),
  })
  assert.equal(outcome.ok, false)
  assert.deepEqual(published, [])
})

test('supplier replay does not publish', async () => {
  const published: ScanEvent[] = []
  const outcome = await processScanRequest(supplierInput, {
    ...fakeDeps,
    resolveCode: async (code) => ({ code, partType: null }),
    findSupplierByKey: async () => ({ code: 'SQ-REPLAY', partNumber: '5220BA42' }),
    createSupplier: () => { throw new Error('must not create') },
    publish: (event) => published.push(event),
  })
  assert.equal(outcome.ok, true)
  assert.deepEqual(published, [])
})

test('production scan creates from the resolved kanban payload, not the raw input', async () => {
  let received = ''
  const jsonInput = {
    ...baseInput,
    rawCode: 'SCN-D5885F64|{"version":1,"kanbanId":"KANBAN-12345","partType":"Assy"}',
  }
  const outcome = await processScanRequest(jsonInput, {
    ...fakeDeps,
    resolveCode: async () => ({ code: 'KANBAN-JSON', partType: 'Assy' }),
    createProduction: async (code) => {
      received = code
      return createdProduction
    },
  })
  assert.equal(outcome.ok, true)
  assert.equal(received, 'KANBAN-JSON')
})

test('supplier race replay does not audit or publish', async () => {
  const published: ScanEvent[] = []
  let audits = 0
  const outcome = await processScanRequest(supplierInput, {
    ...fakeDeps,
    resolveCode: async (code) => ({ code, partType: null }),
    findSupplierByKey: async () => null,
    createSupplier: async () => ({ ok: true, value: { code: 'SQ-RACE', partNumber: '5220BA42', replayed: true } }),
    audit: async () => { audits += 1 },
    publish: (event) => published.push(event),
  })
  assert.ok(outcome.ok)
  assert.equal(outcome.status, 201)
  assert.equal(audits, 0)
  assert.deepEqual(published, [])
})

test('audit detail carries device id and derived source', async () => {
  const seen: string[] = []
  await processScanRequest(baseInput, {
    ...fakeDeps,
    audit: async (_actor, detail) => { seen.push(detail) },
  })
  assert.match(seen[0], /scannerDeviceId=device-1/)
  assert.match(seen[0], /source=wireless/)
})

test('JWT scan with a valid prefix also updates scanner lastSeen', async () => {
  const seen: string[] = []
  const userInput = {
    ...baseInput,
    principal: {
      kind: 'user',
      id: 'user-1',
      name: 'Operator',
      role: 'operator_assy',
      scannerDeviceId: 'device-1',
      source: 'hid',
    },
  }
  await processScanRequest(userInput, {
    ...fakeDeps,
    updateLastSeen: async (deviceId) => { seen.push(deviceId) },
  })
  assert.deepEqual(seen, ['device-1'])
})

test('default audit does not write because scan helpers already write the audit row', async () => {
  let writes = 0
  const original = prisma.auditLog.create
  const patched = async () => { writes += 1 }
  ;(prisma.auditLog as unknown as { create: unknown }).create = patched
  try {
    await defaultScanProcessDeps.audit(
      { id: 'device-1', name: 'Scanner HP', kind: 'device', scannerDeviceId: 'device-1', source: 'wireless' },
      'detail',
    )
  } finally {
    ;(prisma.auditLog as unknown as { create: unknown }).create = original
  }
  assert.equal(writes, 0)
})

test('HID user scan without pairing runs with no device update', async () => {
  let updates = 0
  const seen: string[] = []
  const hidInput = {
    ...baseInput,
    principal: {
      kind: 'user',
      id: 'user-1',
      name: 'Operator',
      role: 'operator_assy',
      source: 'hid',
    },
    pairingCode: undefined,
    rawCode: '{"version":1,"kanbanId":"KANBAN-12345","partType":"Assy"}',
    source: 'hid',
    deviceName: 'HID',
  }
  const outcome = await processScanRequest(hidInput, {
    ...fakeDeps,
    updateLastSeen: async () => { updates += 1 },
    audit: async (_actor, detail) => { seen.push(detail) },
  })
  assert.equal(outcome.ok, true)
  assert.equal(updates, 0)
  assert.match(seen[0], /source=hid/)
  assert.ok(!seen[0].includes('scannerDeviceId='))
})

test('HID source cannot bypass pairing for a non-HID principal', async () => {
  const hidInput = {
    ...baseInput,
    principal: {
      kind: 'user',
      id: 'user-1',
      name: 'Operator',
      role: 'operator_assy',
      source: 'manual',
    },
    pairingCode: undefined,
    rawCode: '{"version":1,"kanbanId":"KANBAN-12345"}',
    source: 'hid',
    deviceName: 'HID',
  }
  const outcome = await processScanRequest(hidInput, fakeDeps)
  assert.equal(outcome.ok, false)
  if (outcome.ok) return
  assert.equal(outcome.status, 403)
})

test('supplier part type scan queues to supplier, not the collect queue', async () => {
  const published: ScanEvent[] = []
  let productionCalls = 0
  const outcome = await processScanRequest(baseInput, {
    ...fakeDeps,
    resolveCode: async (code) => ({ code, partType: 'Bolt' }),
    createProductionFromPartNumber: async () => {
      productionCalls += 1
      return createdProduction
    },
    publish: (event) => published.push(event),
  })
  assert.equal(outcome.ok, true)
  assert.equal(productionCalls, 0)
  assert.equal(published.length, 1)
  assert.equal(published[0].destination, 'supplier')
})
