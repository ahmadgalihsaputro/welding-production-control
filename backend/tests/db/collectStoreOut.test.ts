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

const actor: ScanActor = { id: 'store-out-test', name: 'Store Out Test', kind: 'user', source: 'hid' }
const scanTime = new Date('2026-11-30T03:00:00.000Z') // 10:00 Jakarta, Shift 1.

interface Fixture {
  partNumber: string
  location: string
  cleanup(): Promise<void>
}

async function createFixture(options: { store: number; packaging: number }): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()
  const partNumber = `SO${suffix}`
  const location = `SO-LOC-${suffix}`
  const line = `SO-LINE-${suffix}`

  await prisma.inventoryLocation.create({
    data: { code: location, name: `SO test ${suffix}`, type: 'Store', line, status: 'active' },
  })
  await prisma.stockItem.create({
    data: {
      partNumber,
      description: `SO test ${suffix}`,
      category: 'Assy',
      store: options.store,
      packaging: options.packaging,
      location,
    },
  })
  await prisma.productionPart.create({
    data: {
      partNumber,
      line,
      type: 'Assy',
      process: 'WELD',
      models: ['MODEL-A'],
      packaging: options.packaging,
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

async function stockOf(partNumber: string): Promise<number> {
  const stock = await prisma.stockItem.findUniqueOrThrow({ where: { partNumber }, select: { store: true } })
  return stock.store
}

test('satu scan collect mengurangi Store Assy sesuai isi satu Kanban', async () => {
  // Isi satu Kanban 10 pcs, stok awal 100 pcs.
  const fixture = await createFixture({ store: 100, packaging: 10 })
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(result.ok, result.ok ? '' : result.message)

    assert.equal(await stockOf(fixture.partNumber), 90)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)

    const ledgers = await prisma.ledgerEntry.findMany({ where: { partNumber: fixture.partNumber } })
    assert.equal(ledgers.length, 1)
    assert.equal(ledgers[0].type, 'Collect Pickup')
    assert.equal(ledgers[0].qty, -10)
    assert.equal(ledgers[0].balance, 90)
    assert.equal(ledgers[0].location, fixture.location)
    assert.match(ledgers[0].reference, /^SCAN:/)
  } finally {
    await fixture.cleanup()
  }
})

test('replay request yang sama tidak mengurangi stok dua kali', async () => {
  const fixture = await createFixture({ store: 100, packaging: 10 })
  const key = randomUUID()
  try {
    const first = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, key)
    const second = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, key)
    assert.ok(first.ok)
    assert.ok(second.ok)
    assert.equal(second.value.queueItemId, first.value.queueItemId)

    assert.equal(await stockOf(fixture.partNumber), 90)
    assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
  } finally {
    await fixture.cleanup()
  }
})

test('dua scan sah yang berbeda mengurangi stok dua kali sesuai isi Kanban', async () => {
  const fixture = await createFixture({ store: 100, packaging: 10 })
  try {
    const first = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    const second = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(first.ok)
    assert.ok(second.ok)

    assert.equal(await stockOf(fixture.partNumber), 80)
    assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 2)
  } finally {
    await fixture.cleanup()
  }
})

test('dua operator scan bersamaan saat stok hampir habis tidak membuat stok negatif', async () => {
  // Stok 15, kebutuhan satu Kanban 10: hanya satu scan boleh berhasil.
  const fixture = await createFixture({ store: 15, packaging: 10 })
  try {
    const results = await Promise.all([
      createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID()),
      createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID()),
    ])
    const accepted = results.filter((result) => result.ok)
    const rejected = results.filter((result) => !result.ok)
    assert.equal(accepted.length, 1)
    assert.equal(rejected.length, 1)

    assert.equal(await stockOf(fixture.partNumber), 5)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
    if (!rejected[0].ok) assert.match(rejected[0].message, /tidak mencukupi/)
  } finally {
    await fixture.cleanup()
  }
})

test('stok kurang satu pcs dari kebutuhan menolak scan tanpa QueueItem', async () => {
  // Stok 9, kebutuhan satu Kanban 10.
  const fixture = await createFixture({ store: 9, packaging: 10 })
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.status, 409)
    assert.match(
      result.message,
      new RegExp(`Stok Store Assy tidak mencukupi untuk Part Number ${fixture.partNumber}\\. Stok tersedia: 9, kebutuhan satu Kanban: 10\\.`),
    )

    assert.equal(await stockOf(fixture.partNumber), 9)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
    assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 0)
    assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 0)
  } finally {
    await fixture.cleanup()
  }
})

test('stok tepat sama dengan kebutuhan satu Kanban berhasil sampai nol', async () => {
  const fixture = await createFixture({ store: 10, packaging: 10 })
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(result.ok, result.ok ? '' : result.message)
    assert.equal(await stockOf(fixture.partNumber), 0)
  } finally {
    await fixture.cleanup()
  }
})

test('qty fallback: tanpa config, part packaging menentukan isi Kanban', async () => {
  // Tidak ada KanbanPartConfig; ProductionPart.packaging = 50 dipakai.
  const fixture = await createFixture({ store: 60, packaging: 50 })
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(result.ok, result.ok ? '' : result.message)
    assert.equal(await stockOf(fixture.partNumber), 10)

    const ledgers = await prisma.ledgerEntry.findMany({ where: { partNumber: fixture.partNumber } })
    assert.equal(ledgers[0].qty, -50)
  } finally {
    await fixture.cleanup()
  }
})

test('isi Kanban 1 pcs mengurangi satu pcs per scan', async () => {
  const fixture = await createFixture({ store: 5, packaging: 1 })
  try {
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.ok(result.ok, result.ok ? '' : result.message)
    assert.equal(await stockOf(fixture.partNumber), 4)
  } finally {
    await fixture.cleanup()
  }
})

test('lokasi Store Assy tidak aktif menolak scan tanpa Store Out', async () => {
  const fixture = await createFixture({ store: 100, packaging: 10 })
  try {
    await prisma.inventoryLocation.update({
      where: { code: fixture.location },
      data: { status: 'inactive' },
    })
    const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, scanTime, randomUUID())
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.status, 400)
    assert.match(result.message, /tidak aktif/)

    assert.equal(await stockOf(fixture.partNumber), 100)
    assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 0)
    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
  } finally {
    await fixture.cleanup()
  }
})
