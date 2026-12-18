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

const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()

let server: TestServer
let adminToken: string
let leaderToken: string
let adminId: string
let leaderId: string
let s1Id: string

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

async function createPlan(lines: Array<{ partNumber: string; customerCollectQty: number }>, periodEnd = PERIOD_END) {
  const { status, data } = await request(
    'POST',
    '',
    { periodStart: PERIOD_START, periodEnd, lines },
    adminToken,
  )
  assert.equal(status, 201, `plan create failed: ${JSON.stringify(data)}`)
  scope.recordPlan(data.id)
  planNumbers.add(data.planNumber)
  return data
}

async function calculateAndPersist(planId: string) {
  const { status, data } = await request('POST', `/${planId}/calculate?persist=1`, undefined, adminToken)
  assert.equal(status, 200, `calculate persist failed: ${JSON.stringify(data)}`)
  return data
}

async function approvePlan(planId: string, reason?: string, token = adminToken) {
  return request('POST', `/${planId}/approve`, { reason }, token)
}

async function releasePlan(planId: string, releaseReason: string, releaseKey?: string, token = adminToken) {
  return request('POST', `/${planId}/release`, { releaseReason, releaseKey }, token)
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

  if (planNumbers.size > 0) {
    await prisma.auditLog.deleteMany({ where: { line: { in: [...planNumbers] } } })
  }
  await cleanupWeeklyPlans(prisma, scope)

  await prisma.productionPart.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.user.deleteMany({ where: { id: { startsWith: PREFIX } } })

}

describe('Stage 4 Approval & Release HTTP Integration', () => {
  before(async () => {
    server = await startTestServer({ simulateStage4BusinessApproval: true })

    await prisma.stockItem.createMany({
      data: [
        { partNumber: NORMAL_PART, category: 'Assy', location: 'Store Assy', description: 'Normal part', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: OVERLOAD_PART, category: 'Assy', location: 'Store Assy', description: 'Overload part', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: NO_CYCLE_PART, category: 'Assy', location: 'Store Assy', description: 'No cycle time part', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
      ],
    })
    await prisma.productionPart.createMany({
      data: [
        { partNumber: NORMAL_PART, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 60, status: 'active' },
        { partNumber: OVERLOAD_PART, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 300, status: 'active' },
        { partNumber: NO_CYCLE_PART, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: null, status: 'active' },
      ],
    })

    const [fixtureS1Id] = await config.shifts()
    s1Id = fixtureS1Id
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

    for (const detail of data.details) {
      assert.equal(detail.releasedQty, detail.plannedQtyPcs, 'Released qty must equal plannedQtyPcs')
      assert.equal(detail.backlogPcs, 0, 'Normal plan should have 0 backlog')
      assert.equal(detail.status, 'success')
    }

    const queueItems = await getQueueItems(NORMAL_PART)
    assert.equal(queueItems.length, data.createdQueueItems)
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

    const { status: secondStatus, data: second } = await releasePlan(plan.id, 'Second release', releaseKey)
    assert.equal(secondStatus, 200)
    assert.equal(second.createdQueueItems, 0)
    assert.equal(second.releaseBatch, releaseKey)

    // Replay creates nothing: the count is still the one from the first release.
    assert.equal((await getQueueItems(NORMAL_PART)).length - before, first.createdQueueItems)
    assert.deepEqual((await getDays(plan.id)).map((day) => day.releaseKey), keysAfterFirst)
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

    await prisma.shiftConfig.update({ where: { id: s1Id }, data: { maxOvertimeMinutes: 9 } })
    try {
      const { status, data } = await approvePlan(plan.id, 'Valid reason for approval')
      assert.equal(status, 400, JSON.stringify(data))
      assert.ok(data.message.includes('SHIFT_CONFIG_MISMATCH'))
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
