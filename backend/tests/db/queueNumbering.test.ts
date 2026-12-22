import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { allocateQueueNo, createCollectQueueItem, queueOrderPhases } from '../../src/shared/queue.js'
import { cleanupWeeklyPlans, createFixtureScope } from '../helpers/fixtureScope.js'
const { releasePlanToQueue } = await import('../../src/modules/weekly-plan/productionPlanning.service.js')
const { PrismaClient } = await import('@prisma/client')

const prisma = new PrismaClient()

const scope = createFixtureScope('QNO')
const PREFIX = scope.prefix
const PART = `${PREFIX}PART`
const USER_ID = `${PREFIX}user`
const USER_NAME = 'Queue Test'

function readSource(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

function scanInput(seq: number) {
  const kanbanId = `${PREFIX}KB-${seq}`
  return {
    request: {
      partNumber: PART,
      model: 'M1',
      type: 'Assy' as const,
      process: 'Welding',
      sourceShift: 1,
      qty: 10,
      scannedAt: new Date('2026-12-16T08:00:00.000Z'),
      code: kanbanId,
      barcodePayload: JSON.stringify({ kanbanId }),
      kanbanId,
      collectPlanId: null,
      collectDate: new Date('2026-12-16T00:00:00.000Z'),
      planStatus: 'unplanned' as const,
      scanEventId: `${PREFIX}SE-${seq}`,
    },
    part: { line: 'Robot G', process: 'Welding' },
    targetShift: 1,
    sourceBarcodePayload: null,
  }
}

/** Real scan path: one transaction, central queue-number allocator. */
function scanCreate(seq: number) {
  return prisma.$transaction((tx) => createCollectQueueItem(tx, scanInput(seq)))
}

async function createApprovedPlan(dayCount: number, suffix: string, startDay = 14) {
  const planNumber = `${PREFIX}PLAN-${suffix}`
  const days = Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(Date.UTC(2026, 11, startDay + index))
    return {
      collectDate: date,
      customerCollectQty: 20,
      plannedKanban: 2,
      partialPcs: 0,
      cumulativeQty: (index + 1) * 20,
      productionDate: date,
      targetShift: 1,
      plannedQtyPcs: 20,
      allocationStatus: 'OK',
      backlogPcs: 0,
    }
  })

  const plan = await prisma.weeklyProductionPlan.create({
    data: {
      planNumber,
      periodStart: new Date(Date.UTC(2026, 11, startDay)),
      periodEnd: new Date(Date.UTC(2026, 11, startDay + dayCount - 1)),
      workingDays: dayCount,
      status: 'approved',
      hasOverload: false,
      approvedOverload: false,
      approvedByName: USER_NAME,
      approvedAt: new Date(),
      lines: {
        create: [
          {
            partNumber: PART,
            model: 'M1',
            line: 'Robot G',
            customerCollectQty: dayCount * 20,
            qtyPerKanban: 10,
            qtyPerKanbanSource: 'master',
            kanbanRequired: dayCount * 2,
            remainderPcs: 0,
            cycleTimeSeconds: 60,
            masterDataStatus: 'complete',
            days: { create: days },
          },
        ],
      },
    },
  })
  scope.recordPlan(plan.id)
  return plan
}

function release(planId: string, key: string) {
  return releasePlanToQueue(planId, USER_ID, USER_NAME, 'Queue numbering regression', `${PREFIX}${key}`)
}

async function queueStats() {
  const rows = await prisma.queueItem.findMany({ where: { partNumber: PART }, select: { no: true } })
  return {
    count: rows.length,
    max: rows.reduce((max, row) => Math.max(max, row.no), 0),
    numbers: rows.map((row) => row.no),
  }
}

async function cleanup() {
  // Do not recover or delete rows from earlier runs.
  await prisma.queueItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.auditLog.deleteMany({ where: { line: { startsWith: PREFIX } } })
  await cleanupWeeklyPlans(prisma, scope)
  await prisma.productionPart.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
}

test('each queue creation path uses the one shared number allocator', () => {
  const queueSource = readSource('../../src/shared/queue.ts')
  const collectStart = queueSource.indexOf('export async function createCollectQueueItem')
  const collectBody = queueSource.slice(collectStart, queueSource.indexOf('return tx.queueItem.create', collectStart))
  assert.ok(collectBody.includes('allocateQueueNo'), 'collect must use the shared allocator')

  const planSource = readSource('../../src/modules/weekly-plan/productionPlanning.service.ts')
  const releaseStart = planSource.indexOf('export async function releasePlanToQueue')
  const releaseBody = planSource.slice(releaseStart)
  assert.ok(releaseBody.includes('allocateQueueNo'), 'release must use the shared allocator')
  assert.ok(!releaseBody.includes('queueItem.count'), 'release must not derive numbers from row count')
})

test('queue numbers come from the sequence, not from a row count', () => {
  const source = readSource('../../src/shared/queue.ts')
  const start = source.indexOf('export async function allocateQueueNo')
  const body = source.slice(start, source.indexOf('function isMissingQueueSequence', start))
  assert.match(body, /nextval/i, 'allocator must call nextval')
  assert.match(body, /QueueItem_no_seq/, 'allocator must read the queue number sequence')
  assert.ok(!body.includes('count('), 'allocator must not depend on the current row count')
})

test('migration creates the queue number sequence additively', () => {
  const sql = readSource('../../prisma/migrations/20261216090000_queue_item_no_sequence/migration.sql')
  assert.match(sql, /CREATE SEQUENCE "QueueItem_no_seq"/)
  assert.match(sql, /setval\('"QueueItem_no_seq"'/)
  assert.ok(!/DROP /i.test(sql), 'migration must not drop anything')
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
  const source = readSource('../../src/modules/production/production.ts')
  const start = source.indexOf("'/queue/order'")
  const route = source.slice(start, source.indexOf("'/queue/:id/cancel'", start))
  assert.ok(route.includes('queueOrderPhases'), 'reorder must use the safe phase helper')
  assert.ok(route.includes('phases.temporary'), 'reorder must clear the old range first')
  assert.ok(route.includes('phases.final'), 'reorder must write the final numbers')
})

describe('QueueItem numbering (database)', () => {
  before(async () => {
    await prisma.stockItem.create({
      data: {
        partNumber: PART,
        description: 'Queue numbering part',
        category: 'Assy',
        store: 0,
        safetyStock: 0,
        maxStore: 500,
        packaging: 10,
        location: 'Store Assy',
      },
    })
    await prisma.productionPart.create({
      data: {
        partNumber: PART,
        line: 'Robot G',
        type: 'Assy',
        process: 'Welding',
        models: ['M1'],
        packaging: 10,
        cycleTime: 60,
        status: 'active',
      },
    })
  })

  after(async () => {
    await cleanup()
    await prisma.$disconnect()
  })

  test('allocator returns a strictly increasing number', async () => {
    const first = await prisma.$transaction((tx) => allocateQueueNo(tx))
    const second = await prisma.$transaction((tx) => allocateQueueNo(tx))
    assert.ok(second > first)
  })

  test('1. deleted row does not free its number', async () => {
    const first = await scanCreate(1)
    const second = await scanCreate(2)
    assert.ok(second.no > first.no)

    await prisma.queueItem.delete({ where: { id: second.id } })
    const third = await scanCreate(3)

    assert.ok(third.no > second.no, `expected > ${second.no}, got ${third.no}`)
  })

  test('2. parallel creation yields distinct numbers', async () => {
    const items = await Promise.all(Array.from({ length: 10 }, (_, index) => scanCreate(100 + index)))
    const numbers = items.map((item) => item.no)

    assert.equal(new Set(numbers).size, numbers.length, `duplicate numbers: ${numbers.join(',')}`)
  })

  test('3. scan and release running together keep numbers distinct', async () => {
    const plan = await createApprovedPlan(1, 'SCANREL')
    const before = await queueStats()

    const [scanItem, releaseResult] = await Promise.all([
      scanCreate(200),
      release(plan.id, 'QNO-SCANREL'),
    ])

    assert.equal(releaseResult.createdQueueItems, 2)
    const afterStats = await queueStats()
    assert.equal(afterStats.count, before.count + 1 + releaseResult.createdQueueItems)

    const created = await prisma.queueItem.findMany({
      where: { partNumber: PART, no: { gt: before.max } },
      select: { no: true },
    })
    const numbers = created.map((row) => row.no)
    assert.equal(numbers.length, 1 + releaseResult.createdQueueItems)
    assert.equal(new Set(numbers).size, numbers.length, `duplicate numbers: ${numbers.join(',')}`)
    assert.ok(numbers.includes(scanItem.no))
  })

  test('4. multi-day release allocates one unique number per item', async () => {
    const plan = await createApprovedPlan(3, 'MULTI', 15)
    const before = await queueStats()

    const result = await release(plan.id, 'QNO-MULTI')
    assert.equal(result.createdQueueItems, 6)

    const created = await prisma.queueItem.findMany({
      where: { partNumber: PART, no: { gt: before.max } },
      select: { no: true, kanban: true },
    })
    assert.equal(created.length, 6)
    assert.equal(new Set(created.map((row) => row.no)).size, 6)
    assert.equal(new Set(created.map((row) => row.kanban)).size, 6)
  })

  test('5. idempotent retry creates no item and consumes no number', async () => {
    const plan = await createApprovedPlan(2, 'RETRY', 21)
    const first = await release(plan.id, 'QNO-RETRY')
    assert.ok(first.createdQueueItems > 0)

    const afterFirst = await queueStats()
    const replay = await release(plan.id, 'QNO-RETRY')

    assert.equal(replay.createdQueueItems, 0)
    const afterReplay = await queueStats()
    assert.equal(afterReplay.count, afterFirst.count)
    assert.equal(afterReplay.max, afterFirst.max)

    const next = await scanCreate(300)
    assert.equal(next.no, afterFirst.max + 1, 'retry must not consume a queue number')
  })
})
