import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { planningFixtures } from '../helpers/planningFixtures.js'


const { prisma } = await import('../../src/shared/prisma.js')
const { createProductionScanFromPartNumber } = await import('../../src/shared/scan.js')
type ScanActor = import('../../src/shared/scan.js').ScanActor

const config = planningFixtures(prisma)
before(() => config.shifts())
after(() => config.restore())

const actor: ScanActor = { id: 'pn-scan-test', name: 'PN Scan Test', kind: 'user', source: 'hid' }
const scanTime = new Date('2026-11-30T03:00:00.000Z') // 10:00 Jakarta, Shift 1.

interface Fixture {
  partNumber: string
  location: string
  cleanup(): Promise<void>
}

async function createFixture(models: string[]): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()
  const partNumber = `PN${suffix}`
  const location = `PN-LOC-${suffix}`
  const line = `PN-LINE-${suffix}`

  await prisma.inventoryLocation.create({
    data: { code: location, name: `PN test ${suffix}`, type: 'Store', line, status: 'active' },
  })
  await prisma.stockItem.create({
    data: {
      partNumber,
      description: `PN test ${suffix}`,
      category: 'Assy',
      store: 250,
      packaging: 25,
      location,
    },
  })
  await prisma.productionPart.create({
    data: {
      partNumber,
      line,
      type: 'Assy',
      process: 'WELD',
      models,
      packaging: 25,
      status: 'active',
    },
  })

  return {
    partNumber,
    location,
    async cleanup() {
      await prisma.kanbanScanEvent.deleteMany({ where: { partNumber } })
      await prisma.queueItem.deleteMany({ where: { partNumber } })
      await prisma.ledgerEntry.deleteMany({ where: { partNumber } })
      await prisma.auditLog.deleteMany({ where: { detail: { contains: partNumber } } })
      await prisma.productionPart.deleteMany({ where: { partNumber } })
      await prisma.stockItem.deleteMany({ where: { partNumber } })
      await prisma.inventoryLocation.deleteMany({ where: { code: location } })
    },
  }
}

test('plain part number scan uses Master qty and creates one queue item', async () => {
  const fixture = await createFixture(['MODEL-A'])
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(result.ok, result.ok ? '' : result.message)
    assert.equal(result.value.partNumber, fixture.partNumber)
    assert.equal(result.value.type, 'Assy')
    assert.ok(result.value.queueItemId)

    const item = await prisma.queueItem.findUnique({ where: { id: result.value.queueItemId! } })
    assert.equal(item?.taken, 25)
    assert.equal(item?.model, 'MODEL-A')
    assert.equal(item?.barcodePayload, fixture.partNumber)
    assert.equal(item?.sourceBarcodePayload, null)
  } finally {
    await fixture.cleanup()
  }
})

test('replaying the same transaction id does not duplicate the queue item', async () => {
  const fixture = await createFixture(['MODEL-A'])
  const key = randomUUID()
  try {
    const first = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, key)
    assert.ok(first.ok)
    const second = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, key)
    assert.ok(second.ok)
    assert.equal(second.value.queueItemId, first.value.queueItemId)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 1)
  } finally {
    await fixture.cleanup()
  }
})

test('two different transaction ids for the same part create two queue items', async () => {
  const fixture = await createFixture(['MODEL-A'])
  try {
    const first = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    const second = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(first.ok)
    assert.ok(second.ok)
    assert.notEqual(first.value.queueItemId, second.value.queueItemId)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 2)
  } finally {
    await fixture.cleanup()
  }
})

test('ambiguous model is rejected instead of guessing models[0]', async () => {
  const fixture = await createFixture(['MODEL-A', 'MODEL-B'])
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.status, 409)
    assert.match(result.message, /ambigu/i)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
  } finally {
    await fixture.cleanup()
  }
})

test('concurrent retries with the same transaction id create one queue item', async () => {
  const fixture = await createFixture(['MODEL-A'])
  const key = randomUUID()
  try {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, key)),
    )
    assert.ok(results.every((result) => result.ok))
    const ids = new Set(results.map((result) => (result.ok ? result.value.queueItemId : null)))
    assert.equal(ids.size, 1)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 1)
  } finally {
    await fixture.cleanup()
  }
})

test('concurrent scans with different transaction ids are all recorded', async () => {
  const fixture = await createFixture(['MODEL-A'])
  try {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID()),
      ),
    )
    assert.ok(results.every((result) => result.ok))
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 5)
    assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 5)
  } finally {
    await fixture.cleanup()
  }
})
