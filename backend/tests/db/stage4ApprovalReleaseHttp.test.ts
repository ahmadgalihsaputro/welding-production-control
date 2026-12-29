// HTTP end-to-end test for Stage 4 Approval & Release through real routes.
// Guard DB test. WAJIB di-import paling awal lewat testServer -> testDbGuard.
import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { startTestServer, type TestServer } from '../helpers/testServer.js'
import { TEST_JWT_SECRET as JWT_SECRET } from '../helpers/testDbGuard.js'
import { cleanupWeeklyPlans, createFixtureScope } from '../helpers/fixtureScope.js'
import { planningFixtures } from '../helpers/planningFixtures.js'

const { PrismaClient, Prisma } = await import('@prisma/client')
const prisma = new PrismaClient()

let server: TestServer
let adminToken: string
let leaderToken: string
let adminId: string
let leaderId: string
let s1Id: string
let s2Id: string
let workAreaId: string | undefined
let nonPilotWorkAreaId: string | undefined

const scope = createFixtureScope('HTTP-AR')
const PREFIX = scope.prefix
const config = planningFixtures(prisma)
const PERIOD_START = '2026-12-14'
const PERIOD_END = '2026-12-15'

// Part cycle times:
// - NORM 60 s  → 300 pcs over 2 days = 150 min/day, well inside 1250 min/day
// - OVH 300 s  → 1200 pcs over 2 days = 3000 min/day, well above 1250 min/day
// - NOCT null  → readiness blocker CYCLE_TIME_MISSING
const NORMAL_PART = `${PREFIX}NORM`
const OVERLOAD_PART = `${PREFIX}OVH`
const NO_CYCLE_PART = `${PREFIX}NOCT`
const BOX_PART = `${PREFIX}BOX78`
const SPLIT_TEST_PART = `${PREFIX}SPLIT10`
const SCHEDULE_PART = `${PREFIX}SCHEDULE25`

const NORMAL_QTY = 300
const OVERLOAD_QTY = 1200

// Recorded fixture ids so cleanup never depends on planNumber format.
const planNumbers = new Set<string>()

interface ApiResult {
  status: number
  data: any
}

async function request(method: string, path: string, body?: unknown, token?: string): Promise<ApiResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${server.baseUrl}/api/weekly-plan${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data }
}

async function createPlan(lines: Array<{
  partNumber: string
} & ({ customerCollectQty: number } | { days: { collectDate: string; customerCollectQty: number }[] })>, periodEnd = PERIOD_END, periodStart = PERIOD_START) {
  const { status, data } = await request(
    'POST',
    '',
    { periodStart, periodEnd, lines },
    adminToken,
  )
  assert.equal(status, 201, `plan create failed: ${JSON.stringify(data)}`)
  scope.recordPlan(data.id)
  planNumbers.add(data.planNumber)
  return data
}

async function calculateAndPersist(planId: string, query = '') {
  const { status, data } = await request('POST', `/${planId}/calculate?persist=1${query}`, undefined, adminToken)
  assert.equal(status, 200, `calculate persist failed: ${JSON.stringify(data)}`)
  return data
}

async function approvePlan(planId: string, reason?: string, token = adminToken) {
  return request('POST', `/${planId}/approve`, { reason }, token)
}

async function releasePlan(planId: string, releaseReason: string, releaseKey?: string, token = adminToken) {
  return request('POST', `/${planId}/release`, { releaseReason, releaseKey }, token)
}

async function schedulePlan(
  planId: string,
  input: {
    expectedRevision: number
    previewFingerprint: string
    releaseReason: string
    releaseKey: string
    approvalReason?: string
  },
  token = adminToken,
) {
  return request('POST', `/${planId}/schedule`, input, token)
}

async function getPlanDetail(planId: string) {
  const { status, data } = await request('GET', `/${planId}`, undefined, adminToken)
  assert.equal(status, 200)
  return data
}

async function getDays(planId: string) {
  return prisma.weeklyProductionPlanDay.findMany({
    where: { line: { planId } },
    orderBy: [{ collectDate: 'asc' }, { lineId: 'asc' }],
  })
}

async function getQueueItems(partNumber?: string) {
  const where = { partNumber: partNumber ? scope.ownedKey(partNumber) : { startsWith: PREFIX } }
  return prisma.queueItem.findMany({
    where,
    orderBy: [{ collectDate: 'asc' }, { no: 'asc' }],
  })
}

async function getAuditLogs(planNumber: string) {
  assert.ok(planNumbers.has(planNumber), 'Audit query must use a fixture plan number')
  return prisma.auditLog.findMany({
    where: { line: planNumber },
    orderBy: { createdAt: 'desc' },
  })
}

function makeToken(userId: string, role: string): string {
  return jwt.sign({ sub: userId, role }, JWT_SECRET, { expiresIn: '1h' })
}

function sumBy<T>(rows: T[], pick: (row: T) => number): number {
  return rows.reduce((sum, row) => sum + pick(row), 0)
}

/**
 * IDs and prefixes belong to this run only.
 * Children go before parents (FK RESTRICT on plan/day/line and part/stock).
 */
async function cleanupFixtureData() {
  await prisma.queueItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })

  if (planNumbers.size > 0) {
    await prisma.auditLog.deleteMany({ where: { line: { in: [...planNumbers] } } })
  }
  await cleanupWeeklyPlans(prisma, scope)

  await prisma.productionPart.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.user.deleteMany({ where: { id: { startsWith: PREFIX } } })
  if (workAreaId) await prisma.workArea.deleteMany({ where: { id: workAreaId } })
  if (nonPilotWorkAreaId) await prisma.workArea.deleteMany({ where: { id: nonPilotWorkAreaId } })
}

describe('Stage 4 Approval & Release HTTP Integration', () => {
  before(async () => {
    server = await startTestServer({ simulateStage4BusinessApproval: true })

    const existingArea = await prisma.workArea.findUnique({
      where: { line_type_process: { line: 'Robot G', type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    if (!existingArea) {
      const area = await prisma.workArea.create({
        data: { label: `${PREFIX}Robot G`, line: 'Robot G', type: 'Assy', process: 'Welding' },
        select: { id: true },
      })
      workAreaId = area.id
    }
    const existingNonPilotArea = await prisma.workArea.findUnique({
      where: { line_type_process: { line: 'Robot H', type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    if (!existingNonPilotArea) {
      const area = await prisma.workArea.create({
        data: { label: `${PREFIX}Robot H`, line: 'Robot H', type: 'Assy', process: 'Welding' },
        select: { id: true },
      })
      nonPilotWorkAreaId = area.id
    }

    await prisma.stockItem.createMany({
      data: [
        { partNumber: NORMAL_PART, category: 'Assy', location: 'Store Assy', description: 'Normal part', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: OVERLOAD_PART, category: 'Assy', location: 'Store Assy', description: 'Overload part', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: NO_CYCLE_PART, category: 'Assy', location: 'Store Assy', description: 'No cycle time part', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: BOX_PART, category: 'Assy', location: 'Store Assy', description: '78-piece box', packaging: 78 },
        { partNumber: SPLIT_TEST_PART, category: 'Assy', location: 'Store Assy', description: '10-piece split test box', packaging: 10 },
        { partNumber: SCHEDULE_PART, category: 'Assy', location: 'Store Assy', description: '25-piece schedule box', packaging: 25 },
      ],
    })
    await prisma.productionPart.createMany({
      data: [
        { partNumber: NORMAL_PART, line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 60, status: 'active' },
        { partNumber: OVERLOAD_PART, line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 300, status: 'active' },
        { partNumber: NO_CYCLE_PART, line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: null, status: 'active' },
        { partNumber: BOX_PART, line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 78, cycleTime: 60, status: 'active' },
        { partNumber: SPLIT_TEST_PART, line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 60, status: 'active' },
        { partNumber: SCHEDULE_PART, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 25, cycleTime: 60, status: 'active' },
      ],
    })

    const [fixtureS1Id, fixtureS2Id] = await config.shifts()
    s1Id = fixtureS1Id
    s2Id = fixtureS2Id
    await config.calendar({ workdays: [1, 2, 3, 4, 5], holidays: [] })

    const adminHash = await bcrypt.hash('admin123', 10)
    const leaderHash = await bcrypt.hash('leader123', 10)

    const admin = await prisma.user.create({
      data: {
        id: `${PREFIX}admin`,
        employeeId: `${PREFIX}ADM01`,
        username: `${PREFIX}admin`,
        email: `${PREFIX}admin@test.local`,
        name: 'Admin User',
        password: adminHash,
        role: 'admin',
        roleLabel: 'Administrator',
        area: 'Welding',
        line: 'Robot G',
        status: 'active',
        initials: 'AR',
      },
    })
    const leader = await prisma.user.create({
      data: {
        id: `${PREFIX}leader`,
        employeeId: `${PREFIX}LDR01`,
        username: `${PREFIX}leader`,
        email: `${PREFIX}leader@test.local`,
        name: 'Leader User',
        password: leaderHash,
        role: 'leader',
        roleLabel: 'Leader',
        area: 'Welding',
        line: 'Robot G',
        status: 'active',
        initials: 'LR',
      },
    })

    adminId = admin.id
    leaderId = leader.id
    adminToken = makeToken(adminId, 'admin')
    leaderToken = makeToken(leaderId, 'leader')
  })

  after(async () => {
    try { await cleanupFixtureData() } finally {
      try { await config.restore() } finally {
        await prisma.$disconnect()
        await server?.close()
      }
    }
  })

  async function createOverloadPlan() {
    return createPlan([{ partNumber: OVERLOAD_PART, customerCollectQty: OVERLOAD_QTY }])
  }

  async function createNormalPlan() {
    return createPlan([{ partNumber: NORMAL_PART, customerCollectQty: NORMAL_QTY }])
  }

  test('full-box schedule rounds daily Qty Collect up across both shifts', async (t) => {
    const plan = await createPlan([{ partNumber: BOX_PART, customerCollectQty: 172 }], PERIOD_START)
    const calculation = await calculateAndPersist(plan.id)
    const [allocation] = calculation.dailyAllocations[0].lines
    assert.deepEqual([allocation.s1Pcs, allocation.s2Pcs, allocation.backlogPcs], [156, 78, 0])
    let history = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'asc' },
    })
    assert.deepEqual(history.map((event) => event.action), ['create', 'persist'])

    const overwrite = await request('POST', `/${plan.id}/calculate?persist=1&persistOverwrite=1`, undefined, adminToken)
    assert.equal(overwrite.status, 200, JSON.stringify(overwrite.data))
    history = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'asc' },
    })
    assert.deepEqual(history.map((event) => event.action), ['create', 'persist', 'overwrite'])

    const approval = await approvePlan(plan.id)
    assert.equal(approval.status, 200, JSON.stringify(approval.data))
    const result = await releasePlan(plan.id, 'Release full boxes', `${PREFIX}FULL`)
    assert.equal(result.status, 200, JSON.stringify(result.data))
    history = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'asc' },
    })
    assert.deepEqual(history.map((event) => event.action), ['create', 'persist', 'overwrite', 'approve', 'release'])

    const queue = await getQueueItems(BOX_PART)
    const [day] = await getDays(plan.id)
    const total = sumBy(queue, (item) => item.taken)
    const grouped = await prisma.queueItem.groupBy({
      by: ['targetShift'],
      where: { partNumber: BOX_PART },
      _sum: { taken: true },
      orderBy: { targetShift: 'asc' },
    })
    assert.deepEqual(grouped.map((row) => [row.targetShift, row._sum.taken]), [[1, 156], [2, 78]])
    assert.equal(total, 234)
    assert.equal(day.backlogPcs, 0)
    assert.equal(queue.length, result.data.createdQueueItems)
    assert.equal(total, result.data.details[0].releasedQty)
    assert.deepEqual(result.data.details[0].shiftAllocations, [
      { targetShift: 1, releasedQty: 156 },
      { targetShift: 2, releasedQty: 78 },
    ])
    assert.ok(queue.every((item) => item.line === 'Robot H' && item.process === 'Welding'))
    t.diagnostic(`Prisma: S1=${grouped[0]._sum.taken} PCS, S2=${grouped[1]._sum.taken} PCS; queue=${total} PCS; stored backlog=${day.backlogPcs} PCS`)
  })

  test('preview returns a stable server fingerprint for unchanged inputs', async () => {
    const plan = await createPlan([{
      partNumber: SCHEDULE_PART,
      days: [
        { collectDate: '2026-12-21', customerCollectQty: 75 },
        { collectDate: '2026-12-22', customerCollectQty: 75 },
        { collectDate: '2026-12-23', customerCollectQty: 50 },
        { collectDate: '2026-12-24', customerCollectQty: 50 },
      ],
    }], '2026-12-24', '2026-12-21')

    const first = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    const second = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)

    assert.equal(first.status, 200, JSON.stringify(first.data))
    assert.equal(second.status, 200, JSON.stringify(second.data))
    assert.equal(typeof first.data.previewFingerprint, 'string')
    assert.match(first.data.previewFingerprint, /^[a-f0-9]{64}$/)
    assert.equal(second.data.previewFingerprint, first.data.previewFingerprint)
    assert.equal(first.data.plan.revision, plan.revision)
    assert.equal(first.data.persistResult, null)
  })

  test('schedule rejects a stale preview after packaging changes without changing the draft', async () => {
    const plan = await createPlan([{
      partNumber: SCHEDULE_PART,
      days: [
        { collectDate: '2026-12-21', customerCollectQty: 75 },
        { collectDate: '2026-12-22', customerCollectQty: 75 },
        { collectDate: '2026-12-23', customerCollectQty: 50 },
        { collectDate: '2026-12-24', customerCollectQty: 50 },
      ],
    }], '2026-12-24', '2026-12-21')
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeDays = await getDays(plan.id)
    const beforeAudit = await getAuditLogs(plan.planNumber)
    const beforeQueueIds = new Set(beforeQueue.map((item) => item.id))

    try {
      await prisma.productionPart.update({
        where: { partNumber: SCHEDULE_PART },
        data: { packaging: 30 },
      })
      const result = await schedulePlan(plan.id, {
        expectedRevision: preview.data.plan.revision,
        previewFingerprint: preview.data.previewFingerprint,
        releaseReason: 'Jadwal usang',
        releaseKey: `${PREFIX}STALE-PREVIEW`,
      })
      assert.equal(result.status, 409, JSON.stringify(result.data))
      assert.equal(result.data.code, 'WEEKLY_PLAN_PREVIEW_STALE')
      assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
      assert.deepEqual(await getDays(plan.id), beforeDays)
      assert.deepEqual(await getAuditLogs(plan.planNumber), beforeAudit)
      assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'draft')
    } finally {
      const created = await prisma.queueItem.findMany({
        where: { partNumber: SCHEDULE_PART, id: { notIn: [...beforeQueueIds] } },
        select: { id: true },
      })
      if (created.length) {
        await prisma.queueItem.deleteMany({ where: { id: { in: created.map((item) => item.id) } } })
      }
      const days = await getDays(plan.id)
      await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { planDayId: { in: days.map((day) => day.id) } } })
      await prisma.auditLog.deleteMany({ where: { line: plan.planNumber } })
      await prisma.productionPart.update({
        where: { partNumber: SCHEDULE_PART },
        data: { packaging: 25 },
      })
    }
  })

  test('schedule rejects stale Cycle Time, shift, calendar, and routing inputs', async (t) => {
    const part = await prisma.productionPart.findUniqueOrThrow({ where: { partNumber: SCHEDULE_PART } })
    const s1 = await prisma.shiftConfig.findUniqueOrThrow({ where: { id: s1Id } })
    const originalCalendar = await prisma.appSetting.findUniqueOrThrow({ where: { key: 'production-calendar' } })
    const changes: {
      name: string
      apply: () => Promise<unknown>
      restore: () => Promise<unknown>
    }[] = [
      {
        name: 'Cycle Time',
        apply: () => prisma.productionPart.update({
          where: { partNumber: SCHEDULE_PART },
          data: { cycleTime: (part.cycleTime ?? 60) + 1 },
        }),
        restore: () => prisma.productionPart.update({
          where: { partNumber: SCHEDULE_PART },
          data: { cycleTime: part.cycleTime },
        }),
      },
      {
        name: 'shift capacity',
        apply: () => prisma.shiftConfig.update({ where: { id: s1Id }, data: { operatorCount: s1.operatorCount + 1 } }),
        restore: () => prisma.shiftConfig.update({ where: { id: s1Id }, data: { operatorCount: s1.operatorCount } }),
      },
      {
        name: 'production calendar',
        apply: () => prisma.appSetting.update({
          where: { key: 'production-calendar' },
          data: { value: { workdays: [1, 2, 3, 4, 5], holidays: ['2026-12-22'] } },
        }),
        restore: () => prisma.appSetting.update({
          where: { key: 'production-calendar' },
          data: { value: originalCalendar.value ?? Prisma.JsonNull },
        }),
      },
      {
        name: 'part routing',
        apply: () => prisma.productionPart.update({
          where: { partNumber: SCHEDULE_PART },
          data: { process: `${part.process}-changed` },
        }),
        restore: () => prisma.productionPart.update({
          where: { partNumber: SCHEDULE_PART },
          data: { process: part.process },
        }),
      },
    ]

    for (const change of changes) {
      await t.test(change.name, async () => {
        const plan = await createPlan([{
          partNumber: SCHEDULE_PART,
          days: [
            { collectDate: '2026-12-21', customerCollectQty: 75 },
            { collectDate: '2026-12-22', customerCollectQty: 75 },
            { collectDate: '2026-12-23', customerCollectQty: 50 },
            { collectDate: '2026-12-24', customerCollectQty: 50 },
          ],
        }], '2026-12-24', '2026-12-21')
        const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
        assert.equal(preview.status, 200, JSON.stringify(preview.data))
        const beforeQueue = await getQueueItems(SCHEDULE_PART)
        const beforeQueueIds = new Set(beforeQueue.map((item) => item.id))
        const beforeDays = await getDays(plan.id)
        const beforeAudit = await getAuditLogs(plan.planNumber)

        try {
          await change.apply()
          const result = await schedulePlan(plan.id, {
            expectedRevision: preview.data.plan.revision,
            previewFingerprint: preview.data.previewFingerprint,
            releaseReason: 'Jadwal usang',
            releaseKey: `${PREFIX}STALE-${change.name.replaceAll(' ', '-')}`,
          })
          assert.equal(result.status, 409, JSON.stringify(result.data))
          assert.equal(result.data.code, 'WEEKLY_PLAN_PREVIEW_STALE')
          assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
          assert.deepEqual(await getDays(plan.id), beforeDays)
          assert.deepEqual(await getAuditLogs(plan.planNumber), beforeAudit)
          assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'draft')
        } finally {
          const created = (await getQueueItems(SCHEDULE_PART)).filter((item) => !beforeQueueIds.has(item.id))
          if (created.length) {
            await prisma.queueItem.deleteMany({ where: { id: { in: created.map((item) => item.id) } } })
          }
          await prisma.auditLog.deleteMany({ where: { line: plan.planNumber } })
          await change.restore()
        }
      })
    }
  })

  test('unrelated stock description changes do not stale a schedule preview', async () => {
    const plan = await createPlan([{
      partNumber: SCHEDULE_PART,
      days: [
        { collectDate: '2026-12-21', customerCollectQty: 75 },
        { collectDate: '2026-12-22', customerCollectQty: 75 },
        { collectDate: '2026-12-23', customerCollectQty: 50 },
        { collectDate: '2026-12-24', customerCollectQty: 50 },
      ],
    }], '2026-12-24', '2026-12-21')
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const stock = await prisma.stockItem.findUniqueOrThrow({ where: { partNumber: SCHEDULE_PART } })
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeQueueIds = new Set(beforeQueue.map((item) => item.id))

    try {
      await prisma.stockItem.update({
        where: { partNumber: SCHEDULE_PART },
        data: { description: `${stock.description} unrelated` },
      })
      const result = await schedulePlan(plan.id, {
        expectedRevision: preview.data.plan.revision,
        previewFingerprint: preview.data.previewFingerprint,
        releaseReason: 'Jadwal tetap valid',
        releaseKey: `${PREFIX}UNRELATED`,
      })
      assert.equal(result.status, 200, JSON.stringify(result.data))
      assert.equal(result.data.createdQueueItems, 10)
    } finally {
      const created = (await getQueueItems(SCHEDULE_PART)).filter((item) => !beforeQueueIds.has(item.id))
      if (created.length) {
        await prisma.queueItem.deleteMany({ where: { id: { in: created.map((item) => item.id) } } })
      }
      const days = await getDays(plan.id)
      await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { planDayId: { in: days.map((day) => day.id) } } })
      await prisma.auditLog.deleteMany({ where: { line: plan.planNumber } })
      await prisma.stockItem.update({
        where: { partNumber: SCHEDULE_PART },
        data: { description: stock.description },
      })
    }
  })

  test('/release rejects a new Robot G draft and directs Admin to /schedule', async () => {
    const plan = await createPlan([{
      partNumber: SCHEDULE_PART,
      days: [{ collectDate: '2026-12-21', customerCollectQty: 25 }],
    }], '2026-12-21', '2026-12-21')
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeDays = await getDays(plan.id)
    const beforeAudit = await getAuditLogs(plan.planNumber)

    const result = await releasePlan(plan.id, 'Legacy path blocked', `${PREFIX}LEGACY-DIRECT`)

    assert.equal(result.status, 409, JSON.stringify(result.data))
    assert.equal(result.data.code, 'WEEKLY_PLAN_USE_SCHEDULE')
    assert.match(result.data.message, /schedule/i)
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
    assert.deepEqual(await getDays(plan.id), beforeDays)
    assert.deepEqual(await getAuditLogs(plan.planNumber), beforeAudit)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'draft')
  })

  test('/release sends approved legacy and mixed Robot G plans to reconciliation', async () => {
    const legacyPlan = await createPlan([{
      partNumber: SCHEDULE_PART,
      days: [{ collectDate: '2026-12-21', customerCollectQty: 25 }],
    }], '2026-12-21', '2026-12-21')
    await calculateAndPersist(legacyPlan.id)
    const approval = await approvePlan(legacyPlan.id)
    assert.equal(approval.status, 200, JSON.stringify(approval.data))
    const beforeQueue = await getQueueItems()
    const beforeLegacyDays = await getDays(legacyPlan.id)
    const beforeLegacyAudit = await getAuditLogs(legacyPlan.planNumber)
    const approvedLegacy = await releasePlan(legacyPlan.id, 'Approved legacy plan', `${PREFIX}LEGACY-APPROVED`)
    assert.equal(approvedLegacy.status, 409, JSON.stringify(approvedLegacy.data))
    assert.equal(approvedLegacy.data.code, 'WEEKLY_PLAN_RECONCILIATION_REQUIRED')
    assert.deepEqual(await getQueueItems(), beforeQueue)
    assert.deepEqual(await getDays(legacyPlan.id), beforeLegacyDays)
    assert.deepEqual(await getAuditLogs(legacyPlan.planNumber), beforeLegacyAudit)

    const mixedPlan = await createPlan([
      { partNumber: SCHEDULE_PART, days: [{ collectDate: '2026-12-22', customerCollectQty: 25 }] },
      { partNumber: NORMAL_PART, days: [{ collectDate: '2026-12-22', customerCollectQty: 10 }] },
    ], '2026-12-22', '2026-12-22')
    const beforeMixedDays = await getDays(mixedPlan.id)
    const beforeMixedAudit = await getAuditLogs(mixedPlan.planNumber)
    const mixedRelease = await releasePlan(mixedPlan.id, 'Mixed plan blocked', `${PREFIX}MIXED`)
    assert.equal(mixedRelease.status, 409, JSON.stringify(mixedRelease.data))
    assert.equal(mixedRelease.data.code, 'WEEKLY_PLAN_RECONCILIATION_REQUIRED')
    assert.deepEqual(await getQueueItems(), beforeQueue)
    assert.deepEqual(await getDays(mixedPlan.id), beforeMixedDays)
    assert.deepEqual(await getAuditLogs(mixedPlan.planNumber), beforeMixedAudit)
  })

  test('/schedule rejects a mixed pilot plan without changing its draft', async () => {
    const plan = await createPlan([
      { partNumber: SCHEDULE_PART, days: [{ collectDate: '2026-12-22', customerCollectQty: 25 }] },
      { partNumber: NORMAL_PART, days: [{ collectDate: '2026-12-22', customerCollectQty: 10 }] },
    ], '2026-12-22', '2026-12-22')
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const beforeQueue = await getQueueItems()
    const beforeDays = await getDays(plan.id)
    const beforeAudit = await getAuditLogs(plan.planNumber)

    const result = await schedulePlan(plan.id, {
      expectedRevision: preview.data.plan.revision,
      previewFingerprint: preview.data.previewFingerprint,
      releaseReason: 'Rencana campuran',
      releaseKey: `${PREFIX}MIXED-SCHEDULE`,
    })

    assert.equal(result.status, 409, JSON.stringify(result.data))
    assert.equal(result.data.code, 'WEEKLY_PLAN_SCHEDULE_SCOPE_INVALID')
    assert.deepEqual(await getQueueItems(), beforeQueue)
    assert.deepEqual(await getDays(plan.id), beforeDays)
    assert.deepEqual(await getAuditLogs(plan.planNumber), beforeAudit)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'draft')
  })

  test('overlapping Robot G plans recheck shared shift capacity before both plans can schedule', async () => {
    const date = '2026-12-30'
    const plans = await Promise.all([
      createPlan([{ partNumber: SCHEDULE_PART, days: [{ collectDate: date, customerCollectQty: 25 }] }], date, date),
      createPlan([{ partNumber: SCHEDULE_PART, days: [{ collectDate: date, customerCollectQty: 25 }] }], date, date),
    ])
    const previews = await Promise.all(plans.map((plan) => request('POST', `/${plan.id}/calculate`, undefined, adminToken)))
    assert.ok(previews.every((preview) => preview.status === 200))
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeQueueIds = new Set(beforeQueue.map((item) => item.id))
    const planDayIds = (await Promise.all(plans.map((plan) => getDays(plan.id)))).flat().map((day) => day.id)
    try {
      const results = await Promise.all(plans.map((plan, index) => schedulePlan(plan.id, {
        expectedRevision: previews[index].data.plan.revision,
        previewFingerprint: previews[index].data.previewFingerprint,
        releaseReason: 'Rencana Robot G terpisah',
        releaseKey: `${PREFIX}OVERLAP-${index}`,
      })))

      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409])
      const staleIndex = results.findIndex((result) => result.status === 409)
      assert.equal(results[staleIndex].data.code, 'WEEKLY_PLAN_PREVIEW_STALE')
      assert.equal((await getQueueItems(SCHEDULE_PART)).length - beforeQueue.length, 1)
      const stalePlanId = plans[staleIndex].id
      const refreshed = await request('POST', `/${stalePlanId}/calculate`, undefined, adminToken)
      assert.equal(refreshed.status, 200, JSON.stringify(refreshed.data))
      const accepted = await schedulePlan(stalePlanId, {
        expectedRevision: refreshed.data.plan.revision,
        previewFingerprint: refreshed.data.previewFingerprint,
        releaseReason: 'Rencana Robot G terpisah',
        releaseKey: `${PREFIX}OVERLAP-${staleIndex}`,
      })
      assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
      assert.equal((await getQueueItems(SCHEDULE_PART)).length - beforeQueue.length, 2)
      const slots = await prisma.weeklyPlanReleaseSlot.count({ where: { planDayId: { in: planDayIds } } })
      assert.equal(slots, 2)
    } finally {
      const created = (await getQueueItems(SCHEDULE_PART)).filter((item) => !beforeQueueIds.has(item.id))
      if (created.length) {
        await prisma.queueItem.deleteMany({ where: { id: { in: created.map((item) => item.id) } } })
      }
      await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { planDayId: { in: planDayIds } } })
      await prisma.auditLog.deleteMany({ where: { line: { in: plans.map((plan) => plan.planNumber) } } })
    }
  })

  test('a new order can use the same shift after cancellation while the old Kanban stays archived', async () => {
    const date = '2026-12-31'
    const firstPlan = await createPlan(
      [{ partNumber: SCHEDULE_PART, days: [{ collectDate: date, customerCollectQty: 25 }] }],
      date,
      date,
    )
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeQueueIds = new Set(beforeQueue.map((row) => row.id))
    let secondPlan: Awaited<ReturnType<typeof createPlan>> | undefined
    try {
      const firstPreview = await request('POST', `/${firstPlan.id}/calculate`, undefined, adminToken)
      assert.equal(firstPreview.status, 200, JSON.stringify(firstPreview.data))
      const firstRelease = await schedulePlan(firstPlan.id, {
        expectedRevision: firstPreview.data.plan.revision,
        previewFingerprint: firstPreview.data.previewFingerprint,
        releaseReason: 'Klaim slot pertama',
        releaseKey: `${PREFIX}ARCHIVE-FIRST`,
      })
      assert.equal(firstRelease.status, 200, JSON.stringify(firstRelease.data))
      const item = (await getQueueItems(SCHEDULE_PART)).find((row) =>
        row.productionDate?.toISOString().slice(0, 10) === date && !beforeQueueIds.has(row.id),
      )
      assert.ok(item)
      const cancelled = await request('POST', `/${firstPlan.id}/cancel-items`, {
        targetShift: 1, queueItemIds: [item.id], reason: 'Order pertama dibatalkan',
      }, adminToken)
      assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data))
      const savedSlots = await prisma.weeklyPlanReleaseSlot.count({
        where: { partNumber: SCHEDULE_PART, productionDate: new Date(`${date}T00:00:00.000Z`) },
      })
      assert.equal(savedSlots, 1)
      secondPlan = await createPlan(
        [{ partNumber: SCHEDULE_PART, days: [{ collectDate: date, customerCollectQty: 50 }] }],
        date,
        date,
      )
      const secondPreview = await request('POST', `/${secondPlan.id}/calculate`, undefined, adminToken)
      assert.equal(secondPreview.status, 200, JSON.stringify(secondPreview.data))
      const retry = await schedulePlan(secondPlan.id, {
        expectedRevision: secondPreview.data.plan.revision,
        previewFingerprint: secondPreview.data.previewFingerprint,
        releaseReason: 'Klaim slot kedua',
        releaseKey: `${PREFIX}ARCHIVE-SECOND`,
      })
      assert.equal(retry.status, 200, JSON.stringify(retry.data))
      assert.equal(retry.data.createdQueueItems, 2)
      const oldItem = await prisma.queueItem.findUniqueOrThrow({ where: { id: item.id } })
      const newItems = await prisma.queueItem.findMany({
        where: { weeklyPlanReleaseSlot: { planDay: { line: { planId: secondPlan.id } } } },
        orderBy: { targetShift: 'asc' },
      })
      assert.equal(oldItem.archived, true)
      assert.equal(oldItem.weeklyPlanReleaseSlotId, item.weeklyPlanReleaseSlotId)
      assert.deepEqual(newItems.map((row) => [row.targetShift, row.taken, row.archived]), [[1, 25, false], [2, 25, false]])
      assert.notEqual(newItems[0].weeklyPlanReleaseSlotId, oldItem.weeklyPlanReleaseSlotId)
    } finally {
      const created = (await getQueueItems(SCHEDULE_PART)).filter((row) => !beforeQueueIds.has(row.id))
      if (created.length) {
        await prisma.queueItem.deleteMany({ where: { id: { in: created.map((row) => row.id) } } })
      }
      const planDayIds = (await Promise.all(
        [firstPlan, ...(secondPlan ? [secondPlan] : [])].map((plan) => getDays(plan.id)),
      )).flat().map((day) => day.id)
      await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { planDayId: { in: planDayIds } } })
      await prisma.auditLog.deleteMany({
        where: { line: { in: [firstPlan.planNumber, ...(secondPlan ? [secondPlan.planNumber] : [])] } },
      })
    }
  })

  test('historical queue rows without a provable production slot require reconciliation', async () => {
    const date = '2027-01-06'
    const plan = await createPlan(
      [{ partNumber: SCHEDULE_PART, days: [{ collectDate: date, customerCollectQty: 25 }] }],
      date,
      date,
    )
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const maxNo = await prisma.queueItem.aggregate({ _max: { no: true } })
    const historical = await prisma.queueItem.create({
      data: {
        no: (maxNo._max.no ?? 0) + 1,
        partNumber: SCHEDULE_PART,
        model: 'MODEL-A',
        type: 'Assy',
        line: 'Robot G',
        process: 'Welding',
        targetShift: 1,
        kanban: `${PREFIX}HISTORICAL-UNKNOWN-SHIFT`,
        taken: 25,
        collectDate: new Date(`${date}T00:00:00.000Z`),
        productionDate: null,
        planStatus: 'planned',
        time: '08:00',
      },
    })
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeQueueIds = new Set(beforeQueue.map((item) => item.id))
    const beforeDays = await getDays(plan.id)
    const beforeAudit = await getAuditLogs(plan.planNumber)

    try {
      const result = await schedulePlan(plan.id, {
        expectedRevision: preview.data.plan.revision,
        previewFingerprint: preview.data.previewFingerprint,
        releaseReason: 'Rekonsiliasi slot lama',
        releaseKey: `${PREFIX}HISTORICAL-UNKNOWN`,
      })
      assert.equal(result.status, 409, JSON.stringify(result.data))
      assert.equal(result.data.code, 'WEEKLY_PLAN_SCHEDULE_RECONCILIATION_REQUIRED')
      assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
      assert.deepEqual(await getDays(plan.id), beforeDays)
      assert.deepEqual(await getAuditLogs(plan.planNumber), beforeAudit)
    } finally {
      const created = (await getQueueItems(SCHEDULE_PART)).filter((item) => !beforeQueueIds.has(item.id))
      if (created.length) {
        await prisma.queueItem.deleteMany({ where: { id: { in: created.map((item) => item.id) } } })
      }
      const days = await getDays(plan.id)
      await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { planDayId: { in: days.map((day) => day.id) } } })
      await prisma.auditLog.deleteMany({ where: { line: plan.planNumber } })
      await prisma.queueItem.delete({ where: { id: historical.id } })
    }
  })

  test('an unlinked legacy item on a later date rolls back earlier slot and queue writes', async () => {
    const firstDate = '2027-01-04'
    const secondDate = '2027-01-05'
    const existingPlan = await createPlan(
      [{ partNumber: SCHEDULE_PART, days: [{ collectDate: secondDate, customerCollectQty: 25 }] }],
      secondDate,
      secondDate,
    )
    let attemptedPlan: Awaited<ReturnType<typeof createPlan>> | undefined
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeQueueIds = new Set(beforeQueue.map((item) => item.id))
    try {
      const existingPreview = await request('POST', `/${existingPlan.id}/calculate`, undefined, adminToken)
      assert.equal(existingPreview.status, 200, JSON.stringify(existingPreview.data))
      const existingRelease = await schedulePlan(existingPlan.id, {
        expectedRevision: existingPreview.data.plan.revision,
        previewFingerprint: existingPreview.data.previewFingerprint,
        releaseReason: 'Klaim tanggal kedua',
        releaseKey: `${PREFIX}SECOND-DATE`,
      })
      assert.equal(existingRelease.status, 200, JSON.stringify(existingRelease.data))
      const existingItem = (await getQueueItems(SCHEDULE_PART)).find((item) => !beforeQueueIds.has(item.id))
      assert.ok(existingItem)
      await prisma.queueItem.update({
        where: { id: existingItem.id },
        data: { weeklyPlanReleaseSlotId: null },
      })
      const queueBeforeAttempt = await getQueueItems(SCHEDULE_PART)

      attemptedPlan = await createPlan([{
        partNumber: SCHEDULE_PART,
        days: [
          { collectDate: firstDate, customerCollectQty: 25 },
          { collectDate: secondDate, customerCollectQty: 25 },
        ],
      }], secondDate, firstDate)
      const preview = await request('POST', `/${attemptedPlan.id}/calculate`, undefined, adminToken)
      assert.equal(preview.status, 200, JSON.stringify(preview.data))
      const beforeDays = await getDays(attemptedPlan.id)
      const beforeAudit = await getAuditLogs(attemptedPlan.planNumber)

      const result = await schedulePlan(attemptedPlan.id, {
        expectedRevision: preview.data.plan.revision,
        previewFingerprint: preview.data.previewFingerprint,
        releaseReason: 'Konflik tanggal kedua',
        releaseKey: `${PREFIX}ROLLBACK-SLOT`,
      })
      assert.equal(result.status, 409, JSON.stringify(result.data))
      assert.equal(result.data.code, 'WEEKLY_PLAN_SCHEDULE_CONFLICT')
      assert.deepEqual(await getQueueItems(SCHEDULE_PART), queueBeforeAttempt)
      assert.deepEqual(await getDays(attemptedPlan.id), beforeDays)
      assert.deepEqual(await getAuditLogs(attemptedPlan.planNumber), beforeAudit)
      assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: attemptedPlan.id } })).status, 'draft')
      const firstDateSlots = await prisma.weeklyPlanReleaseSlot.count({
        where: {
          partNumber: SCHEDULE_PART,
          productionDate: new Date(`${firstDate}T00:00:00.000Z`),
        },
      })
      assert.equal(firstDateSlots, 0)
    } finally {
      const created = (await getQueueItems(SCHEDULE_PART)).filter((item) => !beforeQueueIds.has(item.id))
      if (created.length) {
        await prisma.queueItem.deleteMany({ where: { id: { in: created.map((item) => item.id) } } })
      }
      const plans = [existingPlan, ...(attemptedPlan ? [attemptedPlan] : [])]
      const planDayIds = (await Promise.all(plans.map((plan) => getDays(plan.id)))).flat().map((day) => day.id)
      await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { planDayId: { in: planDayIds } } })
      await prisma.auditLog.deleteMany({ where: { line: { in: plans.map((plan) => plan.planNumber) } } })
    }
  })

  test('preview creates no queue; final schedule creates dated shift units once', async () => {
    const dates = [
      { collectDate: '2026-12-21', customerCollectQty: 75 },
      { collectDate: '2026-12-22', customerCollectQty: 75 },
      { collectDate: '2026-12-23', customerCollectQty: 50 },
      { collectDate: '2026-12-24', customerCollectQty: 50 },
    ]
    const plan = await createPlan(
      [{ partNumber: SCHEDULE_PART, days: dates }],
      '2026-12-24',
      '2026-12-21',
    )
    const createdHistory = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'asc' },
    })
    assert.deepEqual(createdHistory.map((event) => event.action), ['create'])
    const before = await getQueueItems(SCHEDULE_PART)
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    assert.equal(preview.data.plan.revision, plan.revision)
    assert.equal(preview.data.persistResult, null)
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), before)
    assert.deepEqual(
      (await prisma.weeklyPlanHistoryEvent.findMany({ where: { planId: plan.id }, orderBy: { revision: 'asc' } }))
        .map((event) => event.action),
      ['create'],
    )

    const input = {
      expectedRevision: preview.data.plan.revision,
      previewFingerprint: preview.data.previewFingerprint,
      releaseReason: 'Jadwal Robot G tanggal 21-24',
      releaseKey: `${PREFIX}SCHEDULE`,
    }
    const first = await schedulePlan(plan.id, input)
    assert.equal(first.status, 200, JSON.stringify(first.data))
    assert.equal(first.data.createdQueueItems, 10)
    assert.equal(first.data.releaseBatch, input.releaseKey)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'approved')
    let planHistory = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'desc' },
    })
    assert.deepEqual(planHistory.map((event) => [event.revision, event.action]), [
      [4, 'release'],
      [3, 'approve'],
      [2, 'persist'],
      [1, 'create'],
    ])

    const queue = await getQueueItems(SCHEDULE_PART)
    assert.equal(queue.length - before.length, 10)
    assert.ok(queue.every((item) => item.planStatus === 'planned' && item.taken === 25))
    assert.deepEqual(
      queue.map((item) => [
        item.productionDate?.toISOString().slice(0, 10),
        item.targetShift,
        item.taken,
      ]),
      [
        ['2026-12-21', 1, 25],
        ['2026-12-21', 1, 25],
        ['2026-12-21', 2, 25],
        ['2026-12-22', 1, 25],
        ['2026-12-22', 1, 25],
        ['2026-12-22', 2, 25],
        ['2026-12-23', 1, 25],
        ['2026-12-23', 2, 25],
        ['2026-12-24', 1, 25],
        ['2026-12-24', 2, 25],
      ],
    )
    const claimedSlots = await prisma.$queryRaw<Array<{
      partNumber: string
      productionDate: Date
      targetShift: number
      queueCount: bigint
    }>>`
      SELECT slot."partNumber", slot."productionDate", slot."targetShift", COUNT(item."id") AS "queueCount"
      FROM "WeeklyPlanReleaseSlot" slot
      JOIN "QueueItem" item ON item."weeklyPlanReleaseSlotId" = slot."id"
      JOIN "WeeklyProductionPlanDay" day ON day."id" = slot."planDayId"
      JOIN "WeeklyProductionPlanLine" line ON line."id" = day."lineId"
      WHERE line."planId" = ${plan.id}
      GROUP BY slot."id"
      ORDER BY slot."productionDate", slot."targetShift"
    `
    assert.equal(claimedSlots.length, 8)
    assert.equal(sumBy(claimedSlots, (slot) => Number(slot.queueCount)), 10)

    const response = await fetch(`${server.baseUrl}/api/production/queue`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(response.status, 200)
    const visible = (await response.json() as Array<{ partNumber: string; scheduleState: string }>)
      .filter((item) => item.partNumber === SCHEDULE_PART)
    assert.ok(visible.every((item) => item.scheduleState === 'active'))
    const leaderResponse = await fetch(`${server.baseUrl}/api/production/queue`, {
      headers: { Authorization: `Bearer ${leaderToken}` },
    })
    assert.equal(leaderResponse.status, 200)
    const leaderVisible = (await leaderResponse.json() as Array<{ partNumber: string; scheduleState: string }>)
      .filter((item) => item.partNumber === SCHEDULE_PART)
    assert.ok(leaderVisible.every((item) => item.scheduleState === 'active'))

    const itemId = queue[0].id
    const label = await fetch(`${server.baseUrl}/api/production/queue/${itemId}/label`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(label.status, 403)
    const statusUpdate = await fetch(`${server.baseUrl}/api/production/queue/${itemId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'running' }),
    })
    assert.equal(statusUpdate.status, 403)

    const rowsAfterFirst = await getQueueItems(SCHEDULE_PART)
    const logsAfterFirst = await getAuditLogs(plan.planNumber)
    const revisionAfterFirst = (await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).revision
    const historyAfterFirst = planHistory
    const [replay, concurrentReplay] = await Promise.all([
      schedulePlan(plan.id, input),
      schedulePlan(plan.id, input),
    ])
    assert.equal(replay.status, 200, JSON.stringify(replay.data))
    assert.equal(replay.data.createdQueueItems, 0)
    assert.equal(concurrentReplay.status, 200, JSON.stringify(concurrentReplay.data))
    assert.equal(concurrentReplay.data.createdQueueItems, 0)
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), rowsAfterFirst)
    assert.deepEqual(await getAuditLogs(plan.planNumber), logsAfterFirst)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).revision, revisionAfterFirst)
    planHistory = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'desc' },
    })
    assert.deepEqual(planHistory, historyAfterFirst)
    const historicalReleaseReplay = await releasePlan(plan.id, 'Historical schedule replay', input.releaseKey)
    assert.equal(historicalReleaseReplay.status, 200, JSON.stringify(historicalReleaseReplay.data))
    assert.equal(historicalReleaseReplay.data.createdQueueItems, 0)
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), rowsAfterFirst)
    assert.deepEqual(await getAuditLogs(plan.planNumber), logsAfterFirst)

    try {
      await prisma.productionPart.update({
        where: { partNumber: SCHEDULE_PART },
        data: { packaging: 30, cycleTime: null, process: 'Welding-changed', type: 'Sub_Assy' },
      })
      const replayAfterMasterChange = await schedulePlan(plan.id, input)
      assert.equal(replayAfterMasterChange.status, 200, JSON.stringify(replayAfterMasterChange.data))
      assert.equal(replayAfterMasterChange.data.createdQueueItems, 0)
      assert.deepEqual(replayAfterMasterChange.data.details, replay.data.details)

      const sameKeyDifferentRequest = await schedulePlan(plan.id, {
        ...input,
        releaseReason: 'Alasan berbeda untuk key sama',
      })
      assert.equal(sameKeyDifferentRequest.status, 409, JSON.stringify(sameKeyDifferentRequest.data))
      assert.equal(sameKeyDifferentRequest.data.code, 'WEEKLY_PLAN_SCHEDULE_REPLAY_CONFLICT')
      assert.deepEqual(await getQueueItems(SCHEDULE_PART), rowsAfterFirst)
      assert.deepEqual(await getAuditLogs(plan.planNumber), logsAfterFirst)
    } finally {
      await prisma.productionPart.update({
        where: { partNumber: SCHEDULE_PART },
        data: { packaging: 25, cycleTime: 60, process: 'Welding', type: 'Assy' },
      })
    }

  })

  test('schedule rejects a stale preview revision without writes', async () => {
    const plan = await createPlan([{ partNumber: SCHEDULE_PART, customerCollectQty: 25 }], PERIOD_START)
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    assert.equal(preview.data.plan.revision, plan.revision)
    await prisma.weeklyProductionPlan.update({
      where: { id: plan.id },
      data: { revision: { increment: 1 } },
    })

    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const result = await schedulePlan(plan.id, {
      expectedRevision: preview.data.plan.revision,
      previewFingerprint: preview.data.previewFingerprint,
      releaseReason: 'Jadwal revisi lama',
      releaseKey: `${PREFIX}STALE`,
    })
    assert.equal(result.status, 409, JSON.stringify(result.data))
    assert.equal(result.data.code, 'WEEKLY_PLAN_REVISION_CONFLICT')
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'draft')
    assert.deepEqual(await getAuditLogs(plan.planNumber), [])
  })

  test('history insert failure rolls back schedule allocation, approval, queue, and audit', async () => {
    const plan = await createPlan([{ partNumber: SCHEDULE_PART, customerCollectQty: 25 }], PERIOD_START)
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const beforeDays = await getDays(plan.id)
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeAudit = await getAuditLogs(plan.planNumber)
    await prisma.weeklyPlanHistoryEvent.create({
      data: {
        planId: plan.id,
        revision: 3,
        action: 'approve',
        actorId: adminId,
        actorName: 'Reserved revision fixture',
        changes: { summary: {}, fields: [] },
      },
    })

    const result = await schedulePlan(plan.id, {
      expectedRevision: preview.data.plan.revision,
      previewFingerprint: preview.data.previewFingerprint,
      releaseReason: 'Rollback history event',
      releaseKey: `${PREFIX}HISTORY-FAIL`,
    })
    assert.equal(result.status, 409, JSON.stringify(result.data))
    assert.deepEqual(await getDays(plan.id), beforeDays)
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
    assert.deepEqual(await getAuditLogs(plan.planNumber), beforeAudit)
    const savedPlan = await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })
    assert.equal(savedPlan.revision, 1)
    assert.equal(savedPlan.status, 'draft')
    const events = await prisma.weeklyPlanHistoryEvent.findMany({
      where: { planId: plan.id },
      orderBy: { revision: 'asc' },
    })
    assert.deepEqual(events.map((event) => [event.revision, event.actorName]), [
      [1, 'Admin User'],
      [3, 'Reserved revision fixture'],
    ])
  })

  test('schedule rolls back allocation, approval, queue, and audit when a later day insert conflicts', async () => {
    const dates = [
      { collectDate: '2026-12-28', customerCollectQty: 25 },
      { collectDate: '2026-12-29', customerCollectQty: 25 },
    ]
    const plan = await createPlan([{ partNumber: SCHEDULE_PART, days: dates }], '2026-12-29', '2026-12-28')
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const days = await getDays(plan.id)
    const otherPlan = await createPlan(
      [{ partNumber: SCHEDULE_PART, days: dates }],
      '2026-12-29',
      '2026-12-28',
    )
    const otherDay = (await getDays(otherPlan.id))[1]
    const releaseKey = `${PREFIX}ROLLBACK-SCHEDULE`
    await prisma.weeklyProductionPlanDay.update({
      where: { id: otherDay.id },
      data: { releaseKey: `${releaseKey}:${days[1].id}` },
    })
    const beforeQueue = await getQueueItems(SCHEDULE_PART)
    const beforeDays = await getDays(plan.id)

    const result = await schedulePlan(plan.id, {
      expectedRevision: preview.data.plan.revision,
      previewFingerprint: preview.data.previewFingerprint,
      releaseReason: 'Rollback jadwal',
      releaseKey,
    })
    assert.equal(result.status, 409, JSON.stringify(result.data))
    assert.match(result.data.message, /releaseKey/)
    assert.deepEqual(await getQueueItems(SCHEDULE_PART), beforeQueue)
    assert.deepEqual(await getDays(plan.id), beforeDays)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).status, 'draft')
    assert.deepEqual(await getAuditLogs(plan.planNumber), [])
  })

  test('approved full-box snapshot stays exact when packaging changes', async () => {
    const plan = await createPlan([{ partNumber: BOX_PART, customerCollectQty: 172 }], PERIOD_START)
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    const persisted = await calculateAndPersist(plan.id)
    assert.deepEqual(persisted.dailyAllocations, preview.data.dailyAllocations)
    const [day] = await getDays(plan.id)
    assert.ok(day.allocationSnapshot && typeof day.allocationSnapshot === 'object' && 'units' in day.allocationSnapshot)
    assert.equal(day.allocationSnapshot.version, 2)
    assert.deepEqual(
      [day.allocationSnapshot.roundedTargetPcs, day.allocationSnapshot.roundingPcs],
      [234, 62],
    )
    assert.deepEqual(day.allocationSnapshot.units, [
      { shift: 1, sequence: 0, pcs: 78, isPartial: false, durationSeconds: 4680 },
      { shift: 1, sequence: 1, pcs: 78, isPartial: false, durationSeconds: 4680 },
      { shift: 2, sequence: 2, pcs: 78, isPartial: false, durationSeconds: 4680 },
    ])
    const beforeIds = new Set((await getQueueItems(BOX_PART)).map((item) => item.id))
    try {
      await prisma.productionPart.update({ where: { partNumber: BOX_PART }, data: { packaging: 10 } })
      const approval = await approvePlan(plan.id)
      assert.equal(approval.status, 200, JSON.stringify(approval.data))
      const result = await releasePlan(plan.id, 'Release approved partial box', `${PREFIX}PARTIAL`)
      assert.equal(result.status, 200, JSON.stringify(result.data))
      const units = (await getQueueItems(BOX_PART)).filter((item) => !beforeIds.has(item.id))
      assert.deepEqual(units.map((item) => [item.targetShift, item.taken]), [[1, 78], [1, 78], [2, 78]])
      assert.equal(result.data.details[0].releasedQty, 234)
      assert.equal(result.data.details[0].backlogPcs, 0)
      const queueResponse = await fetch(new URL('/api/production/queue', server.baseUrl), {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      assert.equal(queueResponse.status, 200)
      const queue = await queueResponse.json()
      for (const unit of units) {
        assert.equal(queue.find((item: { id: string }) => item.id === unit.id).kanbanQuantity, unit.taken)
      }
    } finally {
      await prisma.productionPart.update({ where: { partNumber: BOX_PART }, data: { packaging: 78 } })
    }
  })

  for (const shift of [1, 2] as const) {
    test(`release preserves single-shift S${shift} for a snapshot and a provable legacy day`, async () => {
      const disabledShiftId = shift === 1 ? s2Id : s1Id
      await prisma.shiftConfig.update({ where: { id: disabledShiftId }, data: { active: false } })
      try {
        for (const legacy of [false, true]) {
          const beforeIds = new Set((await getQueueItems(SPLIT_TEST_PART)).map((item) => item.id))
          const plan = await createPlan([{ partNumber: SPLIT_TEST_PART, customerCollectQty: 20 }], PERIOD_START)
          await calculateAndPersist(plan.id)
          const [day] = await getDays(plan.id)
          assert.equal(day.targetShift, shift)
          if (legacy) {
            await prisma.weeklyProductionPlanDay.update({
              where: { id: day.id }, data: { allocationSnapshot: Prisma.DbNull },
            })
          }
          const approval = await approvePlan(plan.id)
          assert.equal(approval.status, 200, JSON.stringify(approval.data))
          const result = await releasePlan(plan.id, 'Release one shift', `${PREFIX}S${shift}-${legacy}`)
          assert.equal(result.status, 200, JSON.stringify(result.data))
          const items = (await getQueueItems(SPLIT_TEST_PART)).filter((item) => !beforeIds.has(item.id))
          assert.deepEqual(items.map((item) => [item.targetShift, item.taken]), [[shift, 10], [shift, 10]])
          assert.deepEqual(result.data.details[0].shiftAllocations, [{ targetShift: shift, releasedQty: 20 }])
        }
      } finally {
        await prisma.shiftConfig.update({ where: { id: disabledShiftId }, data: { active: true } })
      }
    })
  }

  test('release keeps parts and both dates separate, and zero allocation creates no queue rows', async (t) => {
    const beforeIds = new Set((await getQueueItems()).map((item) => item.id))
    const plan = await createPlan([
      { partNumber: BOX_PART, days: [
        { collectDate: PERIOD_START, customerCollectQty: 172 },
        { collectDate: PERIOD_END, customerCollectQty: 0 },
      ] },
      { partNumber: SPLIT_TEST_PART, days: [
        { collectDate: PERIOD_START, customerCollectQty: 0 },
        { collectDate: PERIOD_END, customerCollectQty: 30 },
      ] },
    ])
    await calculateAndPersist(plan.id)
    const days = await prisma.weeklyProductionPlanDay.findMany({ where: { line: { planId: plan.id, partNumber: BOX_PART } } })
    const shiftedDay = days.find((day) => day.customerCollectQty === 172)!
    const snapshot = shiftedDay.allocationSnapshot
    assert.ok(snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot))
    // Exercise a distinct approved production date without changing the calendar rule used by calculate.
    const productionDate = '2026-12-16'
    await prisma.weeklyProductionPlanDay.update({
      where: { id: shiftedDay.id },
      data: {
        productionDate: new Date(`${productionDate}T00:00:00.000Z`),
        allocationSnapshot: { ...snapshot, productionDate },
      },
    })
    const approval = await approvePlan(plan.id)
    assert.equal(approval.status, 200, JSON.stringify(approval.data))
    const result = await releasePlan(plan.id, 'Release distinct production dates', `${PREFIX}DATES`)
    assert.equal(result.status, 200, JSON.stringify(result.data))
    const rows = (await getQueueItems()).filter((item) => !beforeIds.has(item.id))
    const dateKey = (date: Date | null) => date?.toISOString().slice(0, 10)
    assert.deepEqual(rows.map((item) => [item.partNumber, dateKey(item.collectDate), dateKey(item.productionDate), item.targetShift, item.taken]), [
      [BOX_PART, PERIOD_START, productionDate, 1, 78],
      [BOX_PART, PERIOD_START, productionDate, 1, 78],
      [BOX_PART, PERIOD_START, productionDate, 2, 78],
      [SPLIT_TEST_PART, PERIOD_END, PERIOD_END, 1, 10],
      [SPLIT_TEST_PART, PERIOD_END, PERIOD_END, 1, 10],
      [SPLIT_TEST_PART, PERIOD_END, PERIOD_END, 2, 10],
    ])
    const empty = result.data.details.filter((detail: { status: string }) => detail.status === 'no-release-needed')
    assert.deepEqual(empty.map((detail: { releasedQty: number }) => detail.releasedQty), [0, 0])
    const detail = result.data.details.find((row: { dayId: string }) => row.dayId === shiftedDay.id)
    assert.deepEqual([detail.collectDate, detail.productionDate, detail.releasedQty], [PERIOD_START, productionDate, 234])
    t.diagnostic(`Prisma: collect=${dateKey(rows[0].collectDate)}, production=${dateKey(rows[0].productionDate)}; second part production=${dateKey(rows[2].productionDate)}`)
  })

  test('unpersisted or ambiguous legacy allocations cannot be approved or released', async () => {
    const plan = await createPlan([{ partNumber: BOX_PART, customerCollectQty: 172 }], PERIOD_START)
    const approvalBeforePersist = await approvePlan(plan.id)
    assert.equal(approvalBeforePersist.status, 400)
    assert.match(approvalBeforePersist.data.message, /ALLOCATION_SNAPSHOT_REQUIRED/)

    await calculateAndPersist(plan.id)
    const approval = await approvePlan(plan.id)
    assert.equal(approval.status, 200, JSON.stringify(approval.data))
    const [day] = await getDays(plan.id)
    const before = await getQueueItems(BOX_PART)
    for (const snapshot of [{ version: 2 }, Prisma.DbNull]) {
      await prisma.weeklyProductionPlanDay.update({ where: { id: day.id }, data: { allocationSnapshot: snapshot } })
      const result = await releasePlan(plan.id, 'Cannot verify allocation', `${PREFIX}INVALID`)
      assert.equal(result.status, 409, JSON.stringify(result.data))
      assert.ok(result.data.blockers.includes(`ALLOCATION_SNAPSHOT_REQUIRED:${day.id}`))
      assert.deepEqual(await getQueueItems(BOX_PART), before)
      assert.equal((await getDays(plan.id))[0].releaseKey, null)
    }
    assert.equal((await getAuditLogs(plan.planNumber)).length, 1, 'only the approval was audited')
  })

  test('a release-key conflict on the second day rolls back queue, day stamps, and audit', async () => {
    const plan = await createPlan([{ partNumber: SPLIT_TEST_PART, customerCollectQty: NORMAL_QTY }])
    await calculateAndPersist(plan.id)
    const approval = await approvePlan(plan.id)
    assert.equal(approval.status, 200, JSON.stringify(approval.data))
    const [, secondDay] = await getDays(plan.id)
    const otherPlan = await createPlan([{ partNumber: SPLIT_TEST_PART, customerCollectQty: NORMAL_QTY }])
    const [otherDay] = await getDays(otherPlan.id)
    const key = `${PREFIX}ROLLBACK`
    await prisma.weeklyProductionPlanDay.update({
      where: { id: otherDay.id }, data: { releaseKey: `${key}:${secondDay.id}` },
    })
    const beforeQueue = await getQueueItems(SPLIT_TEST_PART)
    const beforeDays = await getDays(plan.id)
    const beforeLogs = await getAuditLogs(plan.planNumber)
    const result = await releasePlan(plan.id, 'Trigger second-day conflict', key)
    assert.ok(result.status >= 400, JSON.stringify(result.data))
    assert.deepEqual(await getQueueItems(SPLIT_TEST_PART), beforeQueue)
    assert.deepEqual(await getDays(plan.id), beforeDays)
    assert.deepEqual(await getAuditLogs(plan.planNumber), beforeLogs)

    await prisma.weeklyProductionPlanDay.update({ where: { id: otherDay.id }, data: { releaseKey: null } })
    const retry = await releasePlan(plan.id, 'Retry after conflict cleared', key)
    assert.equal(retry.status, 200, JSON.stringify(retry.data))
    assert.ok(retry.data.createdQueueItems > 0)
  })

  test('1. Admin approve overload plan with valid reason (min 10 chars)', async () => {
    const plan = await createOverloadPlan()
    await calculateAndPersist(plan.id)

    const { status, data } = await approvePlan(plan.id, 'Overload approved for production release')

    assert.equal(status, 200, JSON.stringify(data))
    assert.equal(data.ok, true)
    assert.equal(data.plan.status, 'approved')
    assert.equal(data.plan.approvedOverload, true)
    assert.equal(data.plan.approvalReason, 'Overload approved for production release')
    assert.ok(data.plan.approvedAt)
    assert.equal(data.plan.approvedByName, 'Admin User')

    const logs = await getAuditLogs(plan.planNumber)
    const approveLog = logs.find((log) => log.title === 'Weekly Production Plan approved')
    assert.ok(approveLog, 'Audit log for approval not found')
    assert.ok(approveLog.detail.includes('Overload approved for release'))
  })

  test('2. Approve overload plan with reason < 10 chars → 422', async () => {
    const plan = await createOverloadPlan()
    await calculateAndPersist(plan.id)

    const { status, data } = await approvePlan(plan.id, 'Short')

    // Zod validates the request body before the service, so this is a 422.
    assert.equal(status, 422, JSON.stringify(data))
    assert.equal(data.errors[0].path, 'reason')
  })

  test('3. Approve normal plan without reason → OK', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)

    const { status, data } = await approvePlan(plan.id)

    assert.equal(status, 200, JSON.stringify(data))
    assert.equal(data.ok, true)
    assert.equal(data.plan.status, 'approved')
    assert.equal(data.plan.approvedOverload, false)
    assert.equal(data.plan.approvalReason, null)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).revision, plan.revision + 2)
  })

  test('4. Non-Admin approve → 403', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)

    const { status } = await approvePlan(plan.id, 'Valid reason for approval', leaderToken)

    assert.equal(status, 403)
  })

  test('5. Approve non-draft plan → 400', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const { status, data } = await approvePlan(plan.id)

    assert.equal(status, 400)
    assert.ok(data.message.includes('Only draft plans can be approved'))
  })

  test('6. Approval blocked when cycle time missing', async () => {
    const plan = await createPlan([{ partNumber: NO_CYCLE_PART, customerCollectQty: 100 }])
    const { status: calcStatus } = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(calcStatus, 200)

    const { status, data } = await approvePlan(plan.id, 'Valid reason for approval')

    assert.equal(status, 400, JSON.stringify(data))
    assert.ok(data.message.includes('CYCLE_TIME_MISSING'))
  })

  test('7. Release approved plan → QueueItems created with plannedQtyPcs', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const releaseKey = 'TEST-7'
    const { status, data } = await releasePlan(plan.id, 'Release for production', releaseKey)

    assert.equal(status, 200, JSON.stringify(data))
    assert.equal(data.ok, true)
    assert.equal(data.releaseBatch, releaseKey)
    assert.ok(data.createdQueueItems > 0)
    assert.ok(data.details.length > 0)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).revision, plan.revision + 3)

    for (const detail of data.details) {
      assert.equal(detail.releasedQty, detail.plannedQtyPcs, 'Released qty must equal plannedQtyPcs')
      assert.equal(detail.backlogPcs, 0, 'Normal plan should have 0 backlog')
      assert.equal(detail.status, 'success')
    }

    const queueItems = await getQueueItems(NORMAL_PART)
    assert.equal(queueItems.length, data.createdQueueItems)
    assert.ok(queueItems.every((item) => item.weeklyPlanReleaseSlotId === null))
    assert.equal(sumBy(queueItems, (item) => item.taken), sumBy(data.details, (d: any) => d.plannedQtyPcs))

    // Multi-day plan: every day gets its own releaseKey, unique across rows.
    const days = await getDays(plan.id)
    assert.ok(days.length > 1, 'fixture must cover a multi-day plan')
    assert.equal(new Set(days.map((day) => day.releaseKey)).size, days.length)
    for (const day of days) {
      assert.equal(day.releaseKey, `${releaseKey}:${day.id}`)
    }

    const logs = await getAuditLogs(plan.planNumber)
    const releaseLog = logs.find((log) => log.title === 'Production items released from weekly plan')
    assert.ok(releaseLog, 'Audit log for release not found')
    assert.ok(releaseLog.detail.includes(releaseKey))
  })

  test('8. Release: only plannedQtyPcs goes to queue, backlog excluded', async () => {
    const plan = await createOverloadPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id, 'Overload approved for release')

    const { status, data } = await releasePlan(plan.id, 'Release overload plan', 'OVL-8')

    assert.equal(status, 200, JSON.stringify(data))

    const detail = await getPlanDetail(plan.id)
    const plannedTotal = sumBy(
      detail.lines.flatMap((line: any) => line.days),
      (day: any) => day.plannedQtyPcs ?? 0,
    )
    const backlogTotal = sumBy(
      detail.lines.flatMap((line: any) => line.days),
      (day: any) => day.backlogPcs ?? 0,
    )
    const demandTotal = sumBy(
      detail.lines.flatMap((line: any) => line.days),
      (day: any) => day.customerCollectQty ?? 0,
    )

    assert.ok(backlogTotal > 0, 'overload fixture must produce backlog')
    assert.equal(plannedTotal + backlogTotal, demandTotal, 'planned + backlog = demand')

    for (const row of data.details) {
      assert.equal(row.releasedQty, row.plannedQtyPcs)
    }

    const queueItems = await getQueueItems(OVERLOAD_PART)
    assert.equal(queueItems.length, data.createdQueueItems)
    assert.equal(sumBy(queueItems, (item) => item.taken), plannedTotal, 'queue holds planned pcs only')
    assert.equal(sumBy(queueItems, (item) => item.taken), demandTotal - backlogTotal)
  })

  test('9. Release: QueueType matches Master Data (Assy/Sub_Assy)', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    await releasePlan(plan.id, 'Release for type check', 'TYPE-9')

    const queueItems = await getQueueItems(NORMAL_PART)
    assert.ok(queueItems.length > 0)
    for (const item of queueItems) {
      assert.equal(item.type, 'Assy')
      assert.equal(item.process, 'Welding')
    }
  })

  test('10. Release: Part Number, production date, shift not mixed', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    await releasePlan(plan.id, 'Release for separation check', 'SEP-10')

    const queueItems = await getQueueItems(NORMAL_PART)
    const groups = new Map<string, number>()
    for (const item of queueItems) {
      const key = `${item.partNumber}|${item.collectDate?.toISOString().slice(0, 10)}|${item.targetShift}`
      groups.set(key, (groups.get(key) ?? 0) + 1)
      assert.equal(item.partNumber, NORMAL_PART)
      assert.ok(item.collectDate)
      assert.ok(item.targetShift === 1 || item.targetShift === 2)
    }
    assert.ok(groups.size > 0)
  })

  test('11. Idempotency: replay request with same releaseKey does not duplicate QueueItems', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const releaseKey = 'IDEMPOTENT-11'
    const before = (await getQueueItems(NORMAL_PART)).length
    const { status: firstStatus, data: first } = await releasePlan(plan.id, 'First release', releaseKey)
    assert.equal(firstStatus, 200)
    assert.ok(first.createdQueueItems > 0)
    assert.equal((await getQueueItems(NORMAL_PART)).length - before, first.createdQueueItems)
    const keysAfterFirst = (await getDays(plan.id)).map((day) => day.releaseKey)
    const revisionAfterFirst = (await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).revision
    const queueAfterFirst = await getQueueItems(NORMAL_PART)
    const logsAfterFirst = await getAuditLogs(plan.planNumber)
    const ledgerAfterFirst = await prisma.ledgerEntry.count({ where: { partNumber: NORMAL_PART } })

    const { status: secondStatus, data: second } = await releasePlan(plan.id, 'Second release', releaseKey)
    assert.equal(secondStatus, 200)
    assert.equal(second.createdQueueItems, 0)
    assert.equal(second.releaseBatch, releaseKey)

    // Replay creates nothing: the count is still the one from the first release.
    assert.equal((await getQueueItems(NORMAL_PART)).length - before, first.createdQueueItems)
    assert.deepEqual(await getQueueItems(NORMAL_PART), queueAfterFirst)
    assert.deepEqual(await getAuditLogs(plan.planNumber), logsAfterFirst)
    assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: NORMAL_PART } }), ledgerAfterFirst)
    assert.deepEqual((await getDays(plan.id)).map((day) => day.releaseKey), keysAfterFirst)
    assert.equal((await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: plan.id } })).revision, revisionAfterFirst)
  })

  test('12. Concurrency: two simultaneous releases with same key release once', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const releaseKey = 'CONC-SAME-12'
    const before = (await getQueueItems(NORMAL_PART)).length
    const [r1, r2] = await Promise.all([
      releasePlan(plan.id, 'Concurrent release A', releaseKey),
      releasePlan(plan.id, 'Concurrent release B', releaseKey),
    ])

    assert.equal(r1.status, 200, JSON.stringify(r1.data))
    assert.equal(r2.status, 200, JSON.stringify(r2.data))

    const created = [r1.data.createdQueueItems, r2.data.createdQueueItems]
    assert.ok(Math.max(...created) > 0, 'one request must create QueueItems')
    assert.equal(Math.min(...created), 0, 'the concurrent replay must not create duplicates')

    assert.equal((await getQueueItems(NORMAL_PART)).length - before, Math.max(...created))
  })

  test('13. Concurrency: different keys → one release wins, other rejected (A-09)', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const before = (await getQueueItems(NORMAL_PART)).length
    const [r1, r2] = await Promise.all([
      releasePlan(plan.id, 'Concurrent release A', 'CONC-A-13'),
      releasePlan(plan.id, 'Concurrent release B', 'CONC-B-13'),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 409])

    const winner = r1.status === 200 ? r1 : r2
    const loser = winner === r1 ? r2 : r1
    assert.ok(winner.data.createdQueueItems > 0)
    assert.ok(loser.data.message.includes('already released'))

    assert.equal((await getQueueItems(NORMAL_PART)).length - before, winner.data.createdQueueItems)

    const days = await getDays(plan.id)
    const winnerKey = winner.data.releaseBatch
    for (const day of days) {
      assert.equal(day.releaseKey, `${winnerKey}:${day.id}`)
    }
  })

  test('14. Non-Admin release → 403', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const { status } = await releasePlan(plan.id, 'Leader trying to release', 'LEADER-14', leaderToken)

    assert.equal(status, 403)
  })

  test('15. Release unapproved plan → 403', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)

    const { status, data } = await releasePlan(plan.id, 'Trying to release draft plan', 'DRAFT-15')

    assert.equal(status, 403, JSON.stringify(data))
    assert.ok(data.message.includes('must be approved'))
  })

  test('16. Release does not create Store In/Out or LedgerEntry', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const beforeStock = await prisma.stockItem.count({ where: { partNumber: { startsWith: PREFIX } } })
    const beforeLedger = await prisma.ledgerEntry.count({ where: { partNumber: { startsWith: PREFIX } } })

    await releasePlan(plan.id, 'Release should not touch stock', 'STOCK-16')

    const afterStock = await prisma.stockItem.count({ where: { partNumber: { startsWith: PREFIX } } })
    const afterLedger = await prisma.ledgerEntry.count({ where: { partNumber: { startsWith: PREFIX } } })

    assert.equal(afterStock, beforeStock, 'StockItem count should not change')
    assert.equal(afterLedger, beforeLedger, 'LedgerEntry count should not change')
  })

  test('17. Approve blocked when shift config mismatch', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)

      await prisma.shiftConfig.update({ where: { id: s1Id }, data: { maxOvertimeMinutes: 201 } })
      try {
        const { status, data } = await approvePlan(plan.id, 'Valid reason for approval')
        assert.equal(status, 400, JSON.stringify(data))
        assert.ok(data.message.includes('SHIFT_OVERTIME_LIMIT'))
    } finally {
      await prisma.shiftConfig.update({ where: { id: s1Id }, data: { maxOvertimeMinutes: 200 } })
    }
  })

  test('18. Approve blocked when default calendar used', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)

    const invalidCalendar = planningFixtures(prisma)
    try {
      await invalidCalendar.calendar({})
      const { status, data } = await approvePlan(plan.id, 'Valid reason for approval')
      assert.equal(status, 400, JSON.stringify(data))
      assert.ok(data.message.includes('CALENDAR_SOURCE'))
    } finally {
      await invalidCalendar.restore()
    }
  })

  test('19. Release: days with overload status blocked if overload not approved', async () => {
    const plan = await createOverloadPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id, 'Overload approved for release')

    // Simulate a plan whose overload flag was cleared after approval. The
    // approval API always sets approvedOverload = hasOverload, so the only way
    // to reach the blocked-overload branch is a data state change (A-09).
    await prisma.weeklyProductionPlan.update({ where: { id: plan.id }, data: { approvedOverload: false } })

    const before = (await getQueueItems(OVERLOAD_PART)).length
    const { status, data } = await releasePlan(plan.id, 'Release with unapproved overload', 'BLK-19')

    assert.equal(status, 200, JSON.stringify(data))
    assert.equal(data.createdQueueItems, 0)
    assert.ok(data.details.length > 0)
    for (const detail of data.details) {
      assert.equal(detail.status, 'blocked-overload')
    }
    assert.equal((await getQueueItems(OVERLOAD_PART)).length, before)
  })

  test('20. Approval audit log contains correct details', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)

    await approvePlan(plan.id, 'Test approval reason')

    const logs = await getAuditLogs(plan.planNumber)
    const approveLog = logs.find((log) => log.title === 'Weekly Production Plan approved')
    assert.ok(approveLog)
    assert.ok(approveLog.detail.includes(plan.planNumber))
    assert.ok(approveLog.detail.includes('Admin User'))
    assert.ok(approveLog.detail.includes('Normal plan approved'))
  })

  test('21. Release audit log contains correct details', async () => {
    const plan = await createNormalPlan()
    await calculateAndPersist(plan.id)
    await approvePlan(plan.id)

    const { data } = await releasePlan(plan.id, 'Test release reason', 'AUDIT-21')

    const logs = await getAuditLogs(plan.planNumber)
    const releaseLog = logs.find((log) => log.title === 'Production items released from weekly plan')
    assert.ok(releaseLog)
    assert.ok(releaseLog.detail.includes(plan.planNumber))
    assert.ok(releaseLog.detail.includes(data.releaseBatch))
    assert.ok(releaseLog.detail.includes(String(data.createdQueueItems)))
  })
})
