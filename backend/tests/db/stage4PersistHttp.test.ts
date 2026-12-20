// HTTP end-to-end test for Stage 4 persistence through the real route.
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
let workAreaId: string | undefined

const scope = createFixtureScope('HTTP4')
const PREFIX = scope.prefix
const config = planningFixtures(prisma)
const PERIOD_START = '2026-12-14'
const PERIOD_END = '2026-12-15'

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

async function masterRequest(method: string, path: string, body?: unknown): Promise<ApiResult> {
  const res = await fetch(`${server.baseUrl}/api/master${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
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
  return data
}

async function getDays(planId: string) {
  return prisma.weeklyProductionPlanDay.findMany({
    where: { line: { planId } },
    orderBy: [{ collectDate: 'asc' }, { lineId: 'asc' }],
  })
}

function dayKey(lineId: string, collectDate: string) {
  return `${lineId}|${collectDate.slice(0, 10)}`
}

function demandFor(calc: any, lineId: string, collectDate: string): number {
  const line = calc.plan.lines.find((l: any) => l.id === lineId)
  const day = line?.days.find((d: any) => d.collectDate.slice(0, 10) === collectDate.slice(0, 10))
  return day?.customerCollectQty ?? 0
}

function assertResponseInvariants(calc: any) {
  assert.ok(Array.isArray(calc.dailyAllocations))
  assert.ok(calc.dailyAllocations.length > 0)

  let totalPlanned = 0
  let totalBacklog = 0
  let totalDemand = 0
  let totalRoundedTarget = 0

  for (const alloc of calc.dailyAllocations) {
    const planned = alloc.lines.reduce((s: number, l: any) => s + l.plannedQtyPcs, 0)
    const s1 = alloc.lines.reduce((s: number, l: any) => s + l.s1Pcs, 0)
    const s2 = alloc.lines.reduce((s: number, l: any) => s + l.s2Pcs, 0)
    const backlog = alloc.lines.reduce((s: number, l: any) => s + l.backlogPcs, 0)
    const demand = alloc.lines.reduce((s: number, l: any) => {
      const qty = demandFor(calc, l.lineId, alloc.collectDate)
      const box = l.qtyPerKanban
      return s + (qty > 0 && Number.isInteger(box) && box > 0 ? Math.ceil(qty / box) * box : qty)
    }, 0)

    assert.equal(planned, s1 + s2, `plannedQtyPcs = S1 + S2 on ${alloc.collectDate}`)
    assert.equal(planned + backlog, demand, `allocated + backlog = rounded daily Qty Collect on ${alloc.collectDate}`)

    totalPlanned += planned
    totalBacklog += backlog
    totalDemand += alloc.lines.reduce(
      (s: number, l: any) => s + demandFor(calc, l.lineId, alloc.collectDate),
      0,
    )
    totalRoundedTarget += demand
  }

  assert.equal(totalPlanned + totalBacklog, totalRoundedTarget, 'weekly allocated + backlog = rounded daily Qty Collect')
  return { totalPlanned, totalBacklog, totalDemand }
}

function assertPersistedRows(days: any[], calc: any) {
  for (const day of days) {
    assert.ok(day.allocationStatus, 'allocationStatus persisted')
    assert.ok(day.productionDate, 'productionDate persisted')
    assert.equal(day.plannedQtyPcs! + (day.backlogPcs ?? 0), day.customerCollectQty)

    const calcLines = calc.dailyAllocations
      .filter((a: any) => a.collectDate.slice(0, 10) === day.collectDate.toISOString().slice(0, 10))
      .flatMap((a: any) => a.lines)
      .filter((l: any) => l.lineId === day.lineId)
    assert.equal(calcLines.length, 1, `one response line for ${day.lineId}`)
    assert.equal(day.plannedQtyPcs, calcLines[0].plannedQtyPcs)
    assert.equal(day.backlogPcs ?? 0, calcLines[0].backlogPcs)

    if (day.s1NormalMinutes !== null) {
      const used = day.s1NormalMinutes + (day.s1OvertimeMinutes ?? 0)
      const spare = (day.s1NormalSpareMinutes ?? 0) + (day.s1OvertimeSpareMinutes ?? 0)
      assert.equal(used + spare, 680, 'S1 used + spare = 680')
    }
    if (day.s2NormalMinutes !== null) {
      const used = day.s2NormalMinutes + (day.s2OvertimeMinutes ?? 0)
      const spare = (day.s2NormalSpareMinutes ?? 0) + (day.s2OvertimeSpareMinutes ?? 0)
      assert.equal(used + spare, 570, 'S2 used + spare = 570')
    }
  }
}

describe('Stage 4 HTTP end-to-end persistence', () => {
  before(async () => {
    server = await startTestServer({ simulateStage4BusinessApproval: true })

    const existingWorkArea = await prisma.workArea.findUnique({
      where: { line_type_process: { line: 'Robot G', type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    if (!existingWorkArea) {
      const workArea = await prisma.workArea.create({
        data: { label: `${PREFIX}Robot G`, line: 'Robot G', type: 'Assy', process: 'Welding' },
        select: { id: true },
      })
      workAreaId = workArea.id
    }

    const passwordHash = await bcrypt.hash('password123', 10)
    const admin = await prisma.user.create({
      data: {
        employeeId: `${PREFIX}A001`,
        username: `${PREFIX}admin`,
        name: 'HTTP4 Admin',
        email: `${PREFIX}admin@test.local`,
        password: passwordHash,
        role: 'admin',
        roleLabel: 'Administrator',
        area: 'Welding',
        line: 'Robot G',
        status: 'active',
        initials: 'HA',
      },
    })
    adminId = admin.id

    const leader = await prisma.user.create({
      data: {
        employeeId: `${PREFIX}L001`,
        username: `${PREFIX}leader`,
        name: 'HTTP4 Leader',
        email: `${PREFIX}leader@test.local`,
        password: passwordHash,
        role: 'leader',
        roleLabel: 'Leader',
        area: 'Welding',
        line: 'Robot G',
        status: 'active',
        initials: 'HL',
      },
    })
    leaderId = leader.id

    await prisma.stockItem.createMany({
      data: [
        { partNumber: `${PREFIX}OK`, category: 'Assy', location: 'Store Assy', description: 'HTTP4 normal', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: `${PREFIX}MD`, category: 'Assy', location: 'Store Assy', description: 'HTTP4 missing cycle', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: `${PREFIX}OVF`, category: 'Assy', location: 'Store Assy', description: 'HTTP4 overflow', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
      ],
    })
    await prisma.productionPart.createMany({
      data: [
        { partNumber: `${PREFIX}OK`, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 60, status: 'active' },
        { partNumber: `${PREFIX}MD`, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: null, status: 'active' },
        { partNumber: `${PREFIX}OVF`, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 2_000_000_000, status: 'active' },
      ],
    })

    await config.shifts()
    await config.calendar({ workdays: [1, 2, 3, 4, 5], holidays: [] })

    adminToken = jwt.sign({ sub: admin.id }, JWT_SECRET, { expiresIn: '1h' })
    leaderToken = jwt.sign({ sub: leader.id }, JWT_SECRET, { expiresIn: '1h' })
  })

  after(async () => {
    try {
      await cleanupWeeklyPlans(prisma, scope)
      await prisma.productionPart.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
      await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
      const ids = [adminId, leaderId].filter(Boolean)
      if (ids.length) await prisma.user.deleteMany({ where: { id: { in: ids } } })
      if (workAreaId) await prisma.workArea.deleteMany({ where: { id: workAreaId } })
    } finally {
      try { await config.restore() } finally {
        await prisma.$disconnect()
        await server?.close()
      }
    }
  })

  test('1. calculate preview does not persist allocation', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])

    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    assert.equal(preview.data.persistResult, null)
    assert.equal(preview.data.dailyAllocations.length, 2)
    assertResponseInvariants(preview.data)

    const days = await getDays(plan.id)
    assert.equal(days.length, 2)
    for (const day of days) {
      assert.equal(day.allocationStatus, null, 'preview must not write allocationStatus')
      assert.equal(day.plannedQtyPcs, null, 'preview must not write plannedQtyPcs')
      assert.equal(day.backlogPcs, 0)
    }
  })

  test('Master Data cycle-time updates feed the next calculation, not the old plan snapshot', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 234 }])
    assert.equal(plan.lines[0].cycleTimeSeconds, 60)

    const update = await masterRequest('PATCH', `/cycle-time/${PREFIX}OK`, { secondsPerPiece: 62 })
    assert.equal(update.status, 200, JSON.stringify(update.data))
    assert.equal(update.data.secondsPerPiece, 62)

    const masterData = await masterRequest('GET', '/cycle-time')
    assert.equal(masterData.status, 200, JSON.stringify(masterData.data))
    assert.equal(
      masterData.data.find((part: any) => part.partNumber === `${PREFIX}OK`)?.secondsPerPiece,
      62,
    )
    const detail = await request('GET', `/${plan.id}`, undefined, adminToken)
    assert.equal(detail.status, 200)
    assert.equal(detail.data.lines[0].cycleTimeSeconds, 60, 'plan snapshot stays at creation value')
    assert.equal(detail.data.lines[0].part.cycleTime, 62, 'linked Master Data is current')

    for (const { query, allocatedPcs, backlogPcs, minutes } of [
      { query: '', allocatedPcs: 240, backlogPcs: 0, minutes: 248 },
      { query: '?allowPartialBoxes=1', allocatedPcs: 240, backlogPcs: 0, minutes: 248 },
    ]) {
      const preview = await request('POST', `/${plan.id}/calculate${query}`, undefined, adminToken)
      assert.equal(preview.status, 200, JSON.stringify(preview.data))
      assert.equal(preview.data.persistResult, null)
      assert.equal(preview.data.plan.lines[0].cycleTimeSeconds, 62)
      assert.equal(preview.data.dailyAllocations.length, 2)
      for (const day of preview.data.dailyAllocations) {
        assert.equal(day.lines.length, 1)
        assert.equal(day.lines[0].cycleTimeSeconds, 62)
      }
      assert.deepEqual(assertResponseInvariants(preview.data), {
        totalPlanned: allocatedPcs,
        totalBacklog: backlogPcs,
        totalDemand: 234,
      })
      assert.equal(preview.data.weeklySummary.totalBacklogPcs, backlogPcs)
      assert.ok(Math.abs(preview.data.weeklySummary.totalMinutes - minutes) < 1e-9,
        `expected ${minutes} minutes for ${query || 'default full boxes'}`)
    }
  })

  test('2. calculate with persist=1 saves allocation', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])

    const persisted = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    assert.equal(persisted.status, 200, JSON.stringify(persisted.data))
    assert.equal(persisted.data.persistResult.daysUpdated, 2)
    assertResponseInvariants(persisted.data)

    const days = await getDays(plan.id)
    assert.equal(days.length, 2)
    assertPersistedRows(days, persisted.data)
  })

  test('3. GET detail reads persisted allocation back', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])
    const persisted = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    assert.equal(persisted.status, 200, JSON.stringify(persisted.data))

    const detail = await request('GET', `/${plan.id}`, undefined, adminToken)
    assert.equal(detail.status, 200)
    assert.equal(detail.data.lines.length, 1)
    assert.equal(detail.data.lines[0].days.length, 2)

    for (const day of detail.data.lines[0].days) {
      assert.ok(day.allocationStatus, 'GET detail exposes persisted status')
      assert.ok(day.productionDate, 'GET detail exposes productionDate')
      assert.equal(day.plannedQtyPcs + (day.backlogPcs ?? 0), day.customerCollectQty)
    }
  })

  test('4. duplicate persist is rejected with HTTP 409', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])
    const first = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    assert.equal(first.status, 200, JSON.stringify(first.data))

    const duplicate = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.data))
    assert.match(duplicate.data.message, /persistOverwrite=1/)

    const days = await getDays(plan.id)
    assert.equal(days.filter((d) => d.allocationStatus !== null).length, 2)
  })

  test('5. persistOverwrite=1 overwrites without duplicate day rows', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])
    const first = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    assert.equal(first.status, 200, JSON.stringify(first.data))
    const before = await getDays(plan.id)

    const overwrite = await request(
      'POST',
      `/${plan.id}/calculate?persist=1&persistOverwrite=1`,
      undefined,
      adminToken,
    )
    assert.equal(overwrite.status, 200, JSON.stringify(overwrite.data))
    assert.equal(overwrite.data.persistResult.daysUpdated, 2)

    const after = await getDays(plan.id)
    assert.equal(after.length, before.length, 'overwrite must not duplicate day rows')
    assert.equal(after.length, 2)
    assert.equal(new Set(after.map((d) => d.id)).size, 2)
  })

  test('6. overwrite response is consistent with database', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])
    await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    const overwrite = await request(
      'POST',
      `/${plan.id}/calculate?persist=1&persistOverwrite=1`,
      undefined,
      adminToken,
    )
    assert.equal(overwrite.status, 200, JSON.stringify(overwrite.data))
    assertResponseInvariants(overwrite.data)

    const days = await getDays(plan.id)
    assertPersistedRows(days, overwrite.data)

    const before = await getDays(plan.id)
    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    assert.equal(preview.data.persistResult, null)
    const afterPreview = await getDays(plan.id)
    assert.deepEqual(
      afterPreview.map((d) => [d.id, d.allocationStatus, d.plannedQtyPcs, d.backlogPcs, d.updatedAt]),
      before.map((d) => [d.id, d.allocationStatus, d.plannedQtyPcs, d.backlogPcs, d.updatedAt]),
      'preview must not change persisted data',
    )
  })

  test('7. non-Admin user is rejected for calculate and persist', async () => {
    const plan = await createPlan([{ partNumber: `${PREFIX}OK`, customerCollectQty: 1200 }])
    const before = await getDays(plan.id)

    const preview = await request('POST', `/${plan.id}/calculate`, undefined, leaderToken)
    assert.equal(preview.status, 403)

    const persist = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, leaderToken)
    assert.equal(persist.status, 403)

    const overwrite = await request(
      'POST',
      `/${plan.id}/calculate?persist=1&persistOverwrite=1`,
      undefined,
      leaderToken,
    )
    assert.equal(overwrite.status, 403)

    const after = await getDays(plan.id)
    assert.deepEqual(after.map((d) => d.allocationStatus), before.map((d) => d.allocationStatus))
  })

  test('8. missing cycleTime returns MASTER_DATA_MISSING without invented minutes', async () => {
    const plan = await createPlan(
      [{ partNumber: `${PREFIX}MD`, customerCollectQty: 100 }],
      PERIOD_START,
    )
    const before = await getDays(plan.id)

    const preview = await request('POST', `/${plan.id}/calculate`, undefined, adminToken)
    assert.equal(preview.status, 200, JSON.stringify(preview.data))
    assert.equal(preview.data.persistResult, null)
    assert.equal(preview.data.operationalReady, false)
    const missingCycleTime = `CYCLE_TIME_MISSING:${PREFIX}MD`
    assert.ok(preview.data.readinessBlockers.includes(missingCycleTime))
    assert.equal(preview.data.dailyAllocations.length, 1)

    const alloc = preview.data.dailyAllocations[0]
    assert.equal(alloc.lines.length, 1)
    const line = alloc.lines[0]
    assert.equal(alloc.allocationStatus, 'MASTER_DATA_MISSING')
    assert.ok(alloc.masterDataIssues.includes(missingCycleTime))
    assert.equal(line.cycleTimeSeconds, null)
    assert.equal(line.qtyPerKanban, 10)
    assert.equal(demandFor(preview.data, line.lineId, alloc.collectDate), 100)
    assert.equal(alloc.totalMinutes, 0)
    assert.equal(line.totalMinutes, 0)
    assert.equal(line.plannedQtyPcs, 0)
    assert.equal(line.s1Pcs, 0)
    assert.equal(line.s2Pcs, 0)
    assert.equal(line.backlogPcs, 100)
    assert.equal(preview.data.weeklySummary.totalBacklogPcs, 100)
    assert.equal(alloc.backlogUnits.length, 0)
    assert.equal(preview.data.weeklySummary.totalBacklogMinutes, 0)

    const days = await getDays(plan.id)
    assert.deepEqual(days, before, 'preview of missing master data must not change stored days')
    assert.equal(days.length, 1)
    assert.equal(days[0].allocationStatus, null, 'preview of missing master data must not write')
    assert.equal(days[0].plannedQtyPcs, null)
  })

  test('9. calculate and persist are rejected for non-draft plan', async () => {
    const plan = await createPlan(
      [{ partNumber: `${PREFIX}OK`, customerCollectQty: 100 }],
      PERIOD_START,
    )
    await prisma.weeklyProductionPlan.update({
      where: { id: plan.id },
      data: { status: 'approved' },
    })

    for (const path of [`/${plan.id}/calculate`, `/${plan.id}/calculate?persist=1`]) {
      const res = await request('POST', path, undefined, adminToken)
      assert.equal(res.status, 400, JSON.stringify(res.data))
      assert.match(res.data.message, /Only draft plans can be calculated/)
    }

    const days = await getDays(plan.id)
    for (const day of days) assert.equal(day.allocationStatus, null)
  })

  test('10. failed persist transaction leaves no partial allocation', async () => {
    // The overflow part makes one day update exceed the INTEGER range while the
    // first line of the same day already updated. The whole transaction must roll back.
    const plan = await createPlan([
      { partNumber: `${PREFIX}OK`, customerCollectQty: 1200 },
      { partNumber: `${PREFIX}OVF`, customerCollectQty: 2000 },
    ])

    const res = await request('POST', `/${plan.id}/calculate?persist=1`, undefined, adminToken)
    assert.ok(res.status >= 400, `expected failed request, got ${res.status}`)
    assert.notEqual(res.status, 409, 'failure must not be reported as duplicate conflict')

    const days = await getDays(plan.id)
    assert.equal(days.length, 4)
    for (const day of days) {
      assert.equal(day.allocationStatus, null, 'no partial allocation after rollback')
      assert.equal(day.plannedQtyPcs, null)
      assert.equal(day.s1NormalMinutes, null)
      assert.equal(day.s2NormalMinutes, null)
      assert.equal(day.backlogPcs, 0)
    }
  })
})
