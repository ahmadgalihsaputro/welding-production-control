import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { planningFixtures } from '../helpers/planningFixtures.js'


const { prisma } = await import('../../src/shared/prisma.js')
const { createProductionScanFromPartNumber, createProductionScanRequest } = await import('../../src/shared/scan.js')
const { resolveCollectTargetShift } = await import('../../src/shared/collectShift.js')
const { loadProductionCalendar } = await import('../../src/shared/productionCalendar.js')
const { reverseLedgerTransaction } = await import('../../src/modules/report/ledgerReversal.js')
type ScanActor = import('../../src/shared/scan.js').ScanActor
type ScanPartType = import('../../src/shared/scanAccess.js').ScanPartType

const config = planningFixtures(prisma)
before(() => config.shifts())
after(() => config.restore())

const QTY_PER_KANBAN = 20
const SCAN_TIME = new Date('2026-11-30T03:00:00.000Z') // 10:00 Jakarta, Shift 1.

const actor: ScanActor = {
  id: 'scan-collect-test-user',
  name: 'Scan Collect Test',
  kind: 'user',
  source: 'manual',
}

interface Fixture {
  partNumber: string
  partType: ScanPartType
  line: string
  model: string
  storeLocation: string
  targetDate: string
  targetShift: number
  sourceShift: number
  payload(kanbanId: string): string
}

function dateKey(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`)
}

async function createFixture(planPcs?: number, partType: ScanPartType = 'Assy', lineName?: string): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()
  const partNumber = `T5${suffix}`
  const line = lineName ?? `T5-LINE-${suffix}`
  const model = `T5-M-${suffix}`
  const storeLocation = `T5-STORE-${suffix}`

  const [shifts, calendar] = await Promise.all([
    prisma.shiftConfig.findMany({ where: { active: true } }),
    loadProductionCalendar(),
  ])
  const target = resolveCollectTargetShift(SCAN_TIME, shifts, calendar)
  assert.ok(target.ok, `shift resolver failed: ${target.ok ? '' : target.message}`)

  await prisma.inventoryLocation.create({
    data: {
      code: storeLocation,
      name: `Test store ${suffix}`,
      type: 'Store',
      line,
      status: 'active',
    },
  })
  await prisma.stockItem.create({
    data: {
      partNumber,
      description: `Test part ${suffix}`,
      category: partType,
      store: 1000,
      packaging: QTY_PER_KANBAN,
      location: storeLocation,
    },
  })
  await prisma.productionPart.create({
    data: {
      partNumber,
      line,
      type: partType,
      process: 'WELD',
      models: [model],
      packaging: QTY_PER_KANBAN,
      status: 'active',
    },
  })
  await prisma.kanbanPartConfig.create({
    data: {
      partNumber,
      model,
      quantity: QTY_PER_KANBAN,
      storeLocation,
      kanbanType: 'KD',
      nextProcess: 'PAINT',
    },
  })
  if (planPcs !== undefined) {
    await prisma.collectPlan.create({
      data: {
        collectDate: dateKey(target.targetDate),
        collectShift: target.targetShift,
        line,
        partNumber,
        model,
        planPcs,
        planKanban: Math.ceil(planPcs / QTY_PER_KANBAN),
        qtyPerKanbanAtPlan: QTY_PER_KANBAN,
        status: 'active',
      },
    })
  }

  return {
    partNumber,
    partType,
    line,
    model,
    storeLocation,
    targetDate: target.targetDate,
    targetShift: target.targetShift,
    sourceShift: target.sourceShift,
    payload: (kanbanId: string) =>
      JSON.stringify({
        version: 1,
        kanbanId,
        partNumber,
        line,
        model,
        qty: QTY_PER_KANBAN,
        operator: 'T5 Operator',
        shift: target.sourceShift,
        storeLocation,
        kanbanType: 'KD',
        partType,
        process: 'WELD',
        nextProcess: 'PAINT',
      }),
  }
}

async function cleanupFixture(fixture: Fixture): Promise<void> {
  await prisma.kanbanScanEvent.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.queueItem.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.productionRequest.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.collectPlan.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.ledgerEntry.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.auditLog.deleteMany({ where: { title: { contains: fixture.partNumber } } })
  await prisma.kanbanPartConfig.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.productionPart.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.stockItem.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.inventoryLocation.deleteMany({ where: { code: fixture.storeLocation } })
}

async function withFixture<T>(
  planPcs: number | undefined,
  run: (fixture: Fixture) => Promise<T>,
  partType: ScanPartType = 'Assy',
  lineName?: string,
): Promise<T> {
  const fixture = await createFixture(planPcs, partType, lineName)
  try {
    return await run(fixture)
  } finally {
    await cleanupFixture(fixture)
  }
}

test('valid assy collect scan creates QueueItem directly and no pending ProductionRequest', async () => {
  await withFixture(40, async (fixture) => {
    const kanbanId = `${fixture.partNumber}-K1`
    const result = await createProductionScanRequest(fixture.payload(kanbanId), actor, SCAN_TIME)

    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.value.planStatus, 'normal')
    assert.ok(result.value.queueItemId)

    const item = await prisma.queueItem.findUniqueOrThrow({ where: { id: result.value.queueItemId! } })
    assert.equal(item.type, 'Assy')
    assert.equal(item.kanbanId, kanbanId)
    assert.equal(item.status, 'waiting')
    assert.equal(item.sourceShift, fixture.sourceShift)
    assert.equal(item.targetShift, fixture.targetShift)
    assert.equal(item.collectDate?.toISOString().slice(0, 10), fixture.targetDate)
    assert.equal(item.planStatus, 'normal')
    assert.equal(item.taken, QTY_PER_KANBAN)
    assert.match(item.barcodePayload ?? '', new RegExp(kanbanId))
    assert.ok(item.scanEventId)
    assert.ok(item.collectPlanId)

    const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: item.scanEventId! } })
    assert.equal(event.kanbanId, kanbanId)
    assert.equal(event.queueItemId, item.id)
    assert.equal(event.outcome, 'accepted')

    const plan = await prisma.collectPlan.findUniqueOrThrow({ where: { id: item.collectPlanId! } })
    assert.equal(plan.scannedKanban, 1)
    assert.equal(plan.scannedPcs, QTY_PER_KANBAN)
    assert.equal(plan.overKanban, 0)
    assert.equal(plan.overPcs, 0)

    assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)
    const audits = await prisma.auditLog.count({ where: { title: { contains: fixture.partNumber } } })
    assert.equal(audits, 1)
  })
})

test('concurrent Robot G retries with one box and one key record one stock pickup', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    const idempotencyKey = randomUUID()
    try {
      await prisma.stockItem.update({
        where: { partNumber: fixture.partNumber },
        data: { store: QTY_PER_KANBAN },
      })
      const results = await Promise.all([
        createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, idempotencyKey),
        createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, idempotencyKey),
      ])
      assert.ok(results.every((result) => result.ok), results.map((result) => result.ok ? '' : result.message).join('; '))
      if (!results[0].ok || !results[1].ok) return
      assert.equal(results[0].value.queueItemId, undefined)
      assert.equal(results[1].value.queueItemId, undefined)
      assert.equal(results[1].value.id, results[0].value.id)
      assert.equal(await prisma.stockItem.findUniqueOrThrow({
        where: { partNumber: fixture.partNumber },
        select: { store: true },
      }).then((stock) => stock.store), 0)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.auditLog.count({ where: { title: { contains: fixture.partNumber } } }), 1)
      const plan = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
      assert.equal(plan.scannedKanban, 1)
      assert.equal(plan.scannedPcs, QTY_PER_KANBAN)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

test('a new Robot G key takes the next box when stock remains', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      await prisma.stockItem.update({
        where: { partNumber: fixture.partNumber },
        data: { store: 2 * QTY_PER_KANBAN },
      })
      const first = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      const second = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      assert.ok(first.ok, first.ok ? '' : first.message)
      assert.ok(second.ok, second.ok ? '' : second.message)
      assert.notEqual(first.ok && first.value.id, second.ok && second.value.id)
      assert.equal(await prisma.stockItem.findUniqueOrThrow({
        where: { partNumber: fixture.partNumber },
        select: { store: true },
      }).then((stock) => stock.store), 0)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 2)
      assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 2)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
      const plan = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
      assert.equal(plan.scannedKanban, 2)
      assert.equal(plan.scannedPcs, 2 * QTY_PER_KANBAN)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

test('Robot G replay stays stock-only when pilot gate changes', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    const key = randomUUID()
    try {
      await prisma.stockItem.update({
        where: { partNumber: fixture.partNumber },
        data: { store: QTY_PER_KANBAN },
      })
      process.env.STAGE4_OPERATIONS_ENABLED = 'true'
      const first = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, key)
      process.env.STAGE4_OPERATIONS_ENABLED = 'false'
      const replay = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, key)

      assert.ok(first.ok, first.ok ? '' : first.message)
      assert.ok(replay.ok, replay.ok ? '' : replay.message)
      if (!first.ok || !replay.ok) return
      assert.equal(replay.value.id, first.value.id)
      assert.equal(replay.value.queueItemId, undefined)
      assert.equal(await prisma.stockItem.findUniqueOrThrow({
        where: { partNumber: fixture.partNumber },
        select: { store: true },
      }).then((stock) => stock.store), 0)
      assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

test('Robot G legacy Kanban payload keeps duplicate protection in stock-only mode', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      const payload = fixture.payload(`${fixture.partNumber}-LEGACY`)
      const first = await createProductionScanRequest(payload, actor, SCAN_TIME)
      const duplicate = await createProductionScanRequest(payload, actor, SCAN_TIME)

      assert.ok(first.ok, first.ok ? '' : first.message)
      assert.equal(duplicate.ok, false)
      if (duplicate.ok) return
      assert.equal(duplicate.status, 409)
      assert.equal(await prisma.stockItem.findUniqueOrThrow({
        where: { partNumber: fixture.partNumber },
        select: { store: true },
      }).then((stock) => stock.store), 1000 - QTY_PER_KANBAN)
      assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

test('enabled pilot gate preserves queue behavior for a nonpilot line', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      assert.ok(result.ok, result.ok ? '' : result.message)
      if (!result.ok) return
      assert.ok(result.value.queueItemId)
      assert.equal(await prisma.stockItem.findUniqueOrThrow({
        where: { partNumber: fixture.partNumber },
        select: { store: true },
      }).then((stock) => stock.store), 1000 - QTY_PER_KANBAN)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot H')
})

test('enabled pilot gate preserves Sub Assy queue behavior on Robot G', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      assert.ok(result.ok, result.ok ? '' : result.message)
      if (!result.ok) return
      assert.equal(result.value.type, 'Sub_Assy')
      assert.ok(result.value.queueItemId)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Sub_Assy', 'Robot G')
})

test('Robot G without a published plan remains stock-only with no fallback queue', async () => {
  await withFixture(undefined, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      assert.ok(result.ok, result.ok ? '' : result.message)
      if (!result.ok) return
      assert.equal(result.value.planStatus, 'unplanned')
      assert.equal(result.value.queueItemId, undefined)
      const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: result.value.id } })
      assert.equal(event.outcome, 'unplanned')
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.collectPlan.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

test('new stock-only scan with insufficient stock is rejected without side effects', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      await prisma.stockItem.update({
        where: { partNumber: fixture.partNumber },
        data: { store: 0 },
      })
      const result = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      assert.equal(result.ok, false)
      if (result.ok) return
      assert.equal(result.status, 409)
      assert.match(result.message, /tidak mencukupi/i)
      assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 0)
      assert.equal(await prisma.auditLog.count({ where: { title: { contains: fixture.partNumber } } }), 0)
      const plan = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
      assert.equal(plan.scannedKanban, 0)
      assert.equal(plan.scannedPcs, 0)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

test('manual reconciliation verifies stock-only scan trace and leaves correction to Admin', async () => {
  await withFixture(40, async (fixture) => {
    const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
    try {
      await prisma.stockItem.update({
        where: { partNumber: fixture.partNumber },
        data: { store: QTY_PER_KANBAN },
      })
      const scan = await createProductionScanFromPartNumber(fixture.partNumber, actor, SCAN_TIME, randomUUID())
      assert.ok(scan.ok, scan.ok ? '' : scan.message)
      if (!scan.ok) return
      const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: scan.value.id } })
      const pickup = await prisma.ledgerEntry.findFirstOrThrow({
        where: { type: 'Collect Pickup', reference: `SCAN:${event.kanbanId}` },
      })
      assert.equal(event.partNumber, pickup.partNumber)
      assert.equal(event.qtyPcs, Math.abs(pickup.qty))
      assert.equal(event.queueItemId, null)

      await assert.rejects(
        () => reverseLedgerTransaction(prisma, pickup.id, 'Admin Reconciliation Test', 'manual review only'),
        /Pickup stok-only tercatat.*diotorisasi Admin/i,
      )

      assert.equal(await prisma.stockItem.findUniqueOrThrow({
        where: { partNumber: fixture.partNumber },
        select: { store: true },
      }).then((stock) => stock.store), 0)
      assert.equal(await prisma.ledgerEntry.count({
        where: { partNumber: fixture.partNumber, type: 'Reversal' },
      }), 0)
      assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: fixture.partNumber } }), 1)
      assert.equal(await prisma.auditLog.count({ where: { title: { contains: fixture.partNumber } } }), 1)
      const plan = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
      assert.equal(plan.scannedKanban, 1)
      assert.equal(plan.scannedPcs, QTY_PER_KANBAN)
    } finally {
      if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
      else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    }
  }, 'Assy', 'Robot G')
})

const scanPartTypes: ScanPartType[] = ['Assy', 'Sub_Assy', 'Press_Part', 'Child_Part', 'Bolt', 'Nut']

for (const partType of scanPartTypes) {
  test(`${partType} collect scan makes exactly one QueueItem`, async () => {
    await withFixture(40, async (fixture) => {
      const kanbanId = `${fixture.partNumber}-${partType}`
      const result = await createProductionScanRequest(fixture.payload(kanbanId), actor, SCAN_TIME)
      assert.equal(result.ok, true)
      if (!result.ok) return

      const items = await prisma.queueItem.findMany({ where: { partNumber: fixture.partNumber } })
      assert.equal(items.length, 1)
      assert.equal(items[0].type, partType)
      assert.equal(items[0].kanbanId, kanbanId)

      const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: items[0].scanEventId! } })
      assert.equal(event.outcome, 'accepted')
      assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)

      const audit = await prisma.auditLog.findFirstOrThrow({ where: { title: { contains: fixture.partNumber } } })
      assert.match(audit.title, new RegExp(`Scan collect ${partType}`))
      assert.equal(audit.type, partType)
    }, partType)
  })
}

test('Press_Part duplicate kanbanId returns 409 without extra QueueItem', async () => {
  await withFixture(40, async (fixture) => {
    const code = fixture.payload(`${fixture.partNumber}-DUP`)
    const first = await createProductionScanRequest(code, actor, SCAN_TIME)
    assert.equal(first.ok, true)

    const second = await createProductionScanRequest(code, actor, SCAN_TIME)
    assert.equal(second.ok, false)
    if (second.ok) return
    assert.equal(second.status, 409)

    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.auditLog.count({ where: { title: { contains: fixture.partNumber } } }), 1)
  }, 'Press_Part')
})

test('same kanbanId second scan returns 409 and creates nothing extra', async () => {
  await withFixture(40, async (fixture) => {
    const code = fixture.payload(`${fixture.partNumber}-DUP`)
    const first = await createProductionScanRequest(code, actor, SCAN_TIME)
    assert.equal(first.ok, true)
    if (!first.ok) return
    const planBefore = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })

    const second = await createProductionScanRequest(code, actor, SCAN_TIME)
    assert.equal(second.ok, false)
    if (second.ok) return
    assert.equal(second.status, 409)

    assert.equal(await prisma.queueItem.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber: fixture.partNumber } }), 1)
    assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)
    assert.equal(
      await prisma.auditLog.count({ where: { title: { contains: fixture.partNumber } } }),
      1,
    )
    const planAfter = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
    assert.deepEqual(
      {
        scannedPcs: planAfter.scannedPcs,
        scannedKanban: planAfter.scannedKanban,
        overPcs: planAfter.overPcs,
        overKanban: planAfter.overKanban,
      },
      {
        scannedPcs: planBefore.scannedPcs,
        scannedKanban: planBefore.scannedKanban,
        overPcs: planBefore.overPcs,
        overKanban: planBefore.overKanban,
      },
    )
  })
})

test('different kanbanId same part creates separate QueueItems', async () => {
  await withFixture(60, async (fixture) => {
    const first = await createProductionScanRequest(fixture.payload(`${fixture.partNumber}-A`), actor, SCAN_TIME)
    const second = await createProductionScanRequest(fixture.payload(`${fixture.partNumber}-B`), actor, SCAN_TIME)
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)

    const items = await prisma.queueItem.findMany({
      where: { partNumber: fixture.partNumber },
      orderBy: { kanbanId: 'asc' },
    })
    assert.equal(items.length, 2)
    assert.notEqual(items[0].id, items[1].id)
    assert.notEqual(items[0].kanbanId, items[1].kanbanId)
    assert.deepEqual(items.map((item) => item.planStatus), ['normal', 'normal'])

    const plan = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
    assert.equal(plan.scannedKanban, 2)
    assert.equal(plan.scannedPcs, QTY_PER_KANBAN * 2)
    assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)
  })
})

test('over plan scan is accepted with planStatus over_plan', async () => {
  await withFixture(20, async (fixture) => {
    const first = await createProductionScanRequest(fixture.payload(`${fixture.partNumber}-N`), actor, SCAN_TIME)
    const over = await createProductionScanRequest(fixture.payload(`${fixture.partNumber}-O`), actor, SCAN_TIME)
    assert.equal(first.ok, true)
    assert.equal(over.ok, true)
    if (!over.ok) return

    assert.equal(over.value.planStatus, 'over_plan')
    const item = await prisma.queueItem.findUniqueOrThrow({ where: { id: over.value.queueItemId! } })
    assert.equal(item.planStatus, 'over_plan')

    const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: item.scanEventId! } })
    assert.equal(event.outcome, 'over_plan')

    const plan = await prisma.collectPlan.findFirstOrThrow({ where: { partNumber: fixture.partNumber } })
    assert.equal(plan.scannedKanban, 2)
    assert.equal(plan.scannedPcs, QTY_PER_KANBAN * 2)
    assert.equal(plan.overKanban, 1)
    assert.equal(plan.overPcs, QTY_PER_KANBAN)
    assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)
  })
})

test('scan without matching plan is accepted with planStatus unplanned', async () => {
  await withFixture(undefined, async (fixture) => {
    const result = await createProductionScanRequest(fixture.payload(`${fixture.partNumber}-U`), actor, SCAN_TIME)
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.value.planStatus, 'unplanned')

    const item = await prisma.queueItem.findUniqueOrThrow({ where: { id: result.value.queueItemId! } })
    assert.equal(item.planStatus, 'unplanned')
    assert.equal(item.collectPlanId, null)
    assert.equal(item.targetShift, fixture.targetShift)

    const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: item.scanEventId! } })
    assert.equal(event.outcome, 'unplanned')
    assert.equal(event.collectPlanId, null)

    assert.equal(await prisma.productionRequest.count({ where: { partNumber: fixture.partNumber } }), 0)
    assert.equal(await prisma.collectPlan.count({ where: { partNumber: fixture.partNumber } }), 0)
  })
})
