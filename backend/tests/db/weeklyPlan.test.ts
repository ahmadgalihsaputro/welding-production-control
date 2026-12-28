// Guard database test. WAJIB di-import paling awal.
import '../helpers/testDbGuard.js'

import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { startTestServer, type TestServer } from '../helpers/testServer.js'
import { TEST_JWT_SECRET as JWT_SECRET } from '../helpers/testDbGuard.js'
import { cleanupWeeklyPlans, createFixtureScope } from '../helpers/fixtureScope.js'
import { planningFixtures } from '../helpers/planningFixtures.js'
import { currentUserShift } from '../../src/shared/userShift.js'

const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()
const scope = createFixtureScope('WPP-HTTP')
const config = planningFixtures(prisma)
const PART_42 = `${scope.prefix}42`
const PART_43 = `${scope.prefix}43`
const PART_44 = `${scope.prefix}44`
const workAreaIds: string[] = []
const extraUserIds: string[] = []

let server: TestServer
let adminToken: string
let operatorToken: string
let adminId: string
let operatorId: string
const calendar = { workdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-18'] }

async function setupUsers() {
  const passwordHash = await bcrypt.hash('password123', 10)

  const admin = await prisma.user.create({
    data: {
      employeeId: `${scope.prefix}ADM`,
      username: `${scope.prefix}admin`,
      name: 'Admin Test',
      email: 'admin@test.com',
      password: passwordHash,
      role: 'admin',
      roleLabel: 'Administrator',
      area: 'Welding',
      line: 'Robot G',
      status: 'active',
      initials: 'AT',
    },
  })
  adminId = admin.id

  const operator = await prisma.user.create({
    data: {
      employeeId: `${scope.prefix}OPR`,
      username: `${scope.prefix}operator`,
      name: 'Operator Test',
      email: 'operator@test.com',
      password: passwordHash,
      role: 'operator_assy',
      roleLabel: 'Operator Assy',
      area: 'Welding',
      line: 'Robot G',
      status: 'active',
      initials: 'OT',
    },
  })
  operatorId = operator.id

  for (const line of ['Robot G', 'Robot H']) {
    const existingArea = await prisma.workArea.findUnique({
      where: { line_type_process: { line, type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    if (!existingArea) {
      const area = await prisma.workArea.create({
        data: { label: `${scope.prefix}${line}`, line, type: 'Assy', process: 'Welding' },
        select: { id: true },
      })
      workAreaIds.push(area.id)
    }
  }

  // Create test parts (must create StockItem first due to ProductionPart -> StockItem relation)
  await prisma.stockItem.createMany({
    data: [
      { partNumber: PART_42, category: 'Assy', location: 'Store Assy', description: 'Test Part 42', store: 100, safetyStock: 10, maxStore: 500, packaging: 39 },
      { partNumber: PART_43, category: 'Assy', location: 'Store Assy', description: 'Test Part 43', store: 100, safetyStock: 10, maxStore: 500, packaging: 25 },
      { partNumber: PART_44, category: 'Assy', location: 'Store Assy', description: 'Test Part 44', store: 100, safetyStock: 10, maxStore: 500, packaging: 30 },
    ],
  })

  await prisma.productionPart.createMany({
    data: [
      { partNumber: PART_42, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 39, cycleTime: null, status: 'active' },
      { partNumber: PART_43, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-B'], packaging: 25, cycleTime: 12.5, status: 'active' },
      { partNumber: PART_44, line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-C'], packaging: 30, cycleTime: 10.0, status: 'active' },
    ],
  })

  // Seed production calendar (Mon-Sat workdays, 2026-12-18 is holiday)
  await config.calendar(calendar)

  // Login to get tokens
  adminToken = jwt.sign({ sub: admin.id }, JWT_SECRET, { expiresIn: '1h' })
  operatorToken = jwt.sign({ sub: operator.id }, JWT_SECRET, { expiresIn: '1h' })
}

async function cleanup() {
  await cleanupWeeklyPlans(prisma, scope)
  if (workAreaIds.length) await prisma.workArea.deleteMany({ where: { id: { in: workAreaIds } } })
  const where = { partNumber: { startsWith: scope.prefix } }
  await prisma.productionPart.deleteMany({ where })
  await prisma.stockItem.deleteMany({ where })
  const ids = [adminId, operatorId, ...extraUserIds].filter(Boolean)
  if (ids.length) await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

describe('Weekly Plan API — Admin CRUD', () => {
  before(async () => {
    server = await startTestServer()
    await setupUsers()
  })

  after(async () => {
    try { await cleanup() } finally {
      try { await config.restore() } finally {
        await prisma.$disconnect()
        await server?.close()
      }
    }
  })

  async function request(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${server.baseUrl}/api/weekly-plan${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await res.json().catch(() => ({}))
    if (method === 'POST' && path === '' && res.status === 201) scope.recordPlan(data.id)
    return { status: res.status, data }
  }

  test('GET /api/weekly-plan — admin can list plans', async () => {
    const { status, data } = await request('GET', '', undefined, adminToken)
    assert.equal(status, 200)
    assert.ok(Array.isArray(data.data))
  })

  test('GET /api/weekly-plan — operator can list plans', async () => {
    const { status, data } = await request('GET', '', undefined, operatorToken)
    assert.equal(status, 200)
    assert.ok(Array.isArray(data.data))
  })

  test('GET eligible operators returns only active Assy operators with exact in-plan PN skills', async () => {
    const { data: plan } = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: PART_42, customerCollectQty: 100 },
        { partNumber: PART_43, customerCollectQty: 100 },
      ],
    }, adminToken)
    const createUser = async (
      suffix: string,
      role: 'operator_assy' | 'leader',
      status: string,
      shiftBase = 1,
    ) => {
      const user = await prisma.user.create({
        data: {
          employeeId: `${scope.prefix}${suffix}`,
          username: `${scope.prefix}${suffix.toLowerCase()}`,
          name: `${suffix} Name`,
          password: 'test-only',
          role,
          roleLabel: role,
          area: 'Welding',
          line: 'Robot G',
          status,
          initials: suffix.slice(0, 2),
          shiftMode: shiftBase === 2 ? 'rotating' : 'non_shift',
          shiftBase,
          shiftAnchorDate: shiftBase === 2 ? new Date('2026-12-14T00:00:00.000Z') : null,
        },
      })
      extraUserIds.push(user.id)
      return user
    }
    const qualified = await createUser('SKILL-QUAL', 'operator_assy', 'active', 2)
    assert.equal(currentUserShift(qualified, new Date('2026-12-15T04:00:00.000Z')), 2)
    const inactive = await createUser('SKILL-INACTIVE', 'operator_assy', 'inactive')
    const wrongRole = await createUser('SKILL-LEADER', 'leader', 'active')
    const areaOnly = await createUser('SKILL-AREA', 'operator_assy', 'active')
    const outsidePlan = await createUser('SKILL-OUTSIDE', 'operator_assy', 'active')
    await prisma.userPartSkill.createMany({
      data: [
        { userId: qualified.id, partNumber: PART_42 },
        { userId: inactive.id, partNumber: PART_42 },
        { userId: wrongRole.id, partNumber: PART_42 },
        { userId: outsidePlan.id, partNumber: PART_44 },
      ],
    })
    const workArea = await prisma.workArea.findUniqueOrThrow({
      where: { line_type_process: { line: 'Robot G', type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    await prisma.userWorkArea.create({
      data: { userId: areaOnly.id, workAreaId: workArea.id },
    })

    const { status, data } = await request(
      'GET',
      `/${plan.id}/eligible-operators`,
      undefined,
      adminToken,
    )

    assert.equal(status, 200)
    assert.deepEqual(data, {
      items: [
        { partNumber: PART_42, operators: [{ id: qualified.id, name: qualified.name }] },
        { partNumber: PART_43, operators: [] },
      ],
    })
    assert.deepEqual(Object.keys(data.items[0].operators[0]).sort(), ['id', 'name'])
    assert.equal((await request(
      'GET',
      `/${plan.id}/eligible-operators`,
      undefined,
      operatorToken,
    )).status, 403)
  })

  test('GET /api/weekly-plan — default excludes cancelled and retains released plans', async () => {
    const { data: released } = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }, adminToken)
    await prisma.weeklyProductionPlan.update({
      where: { id: released.id },
      data: { status: 'approved' },
    })
    const day = await prisma.weeklyProductionPlanDay.findFirstOrThrow({
      where: { line: { planId: released.id } },
    })
    await prisma.weeklyProductionPlanDay.update({
      where: { id: day.id },
      data: { releaseKey: `${released.id}:released`, releasedAt: new Date() },
    })

    const { data: cancelled } = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_43, customerCollectQty: 1000 }],
    }, adminToken)
    await request('POST', `/${cancelled.id}/cancel`, {}, adminToken)

    const active = await request('GET', '', undefined, adminToken)
    assert.ok(active.data.data.some((plan: any) => plan.id === released.id))
    assert.ok(!active.data.data.some((plan: any) => plan.id === cancelled.id))
    const history = await request('GET', '?status=cancelled', undefined, adminToken)
    assert.ok(history.data.data.some((plan: any) => plan.id === cancelled.id))
  })

  test('POST /api/weekly-plan — admin creates draft plan with 2 parts', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: PART_42, customerCollectQty: 1170 },
        { partNumber: PART_43, customerCollectQty: 500 },
      ],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 201)
    assert.equal(data.status, 'draft')
    assert.equal(data.lines.length, 2)
    assert.equal(data.workingDays, 4) // Tue-Thu, Sat (Fri 12-18 is holiday)
    // Check distribution: 1170 over 4 days = 293, 292, 292, 293 (remainder to earliest)
    const line1 = data.lines.find((l: any) => l.partNumber === PART_42)
    assert.ok(line1)
    assert.equal(line1.masterDataStatus, 'MASTER_DATA_MISSING')
    assert.deepEqual(line1.masterDataIssues, ['CYCLE_TIME_MISSING'])
    // Part 5220BA43 has cycleTime = 12.5
    const line2 = data.lines.find((l: any) => l.partNumber === PART_43)
    assert.ok(line2)
    assert.equal(line2.masterDataStatus, 'OK')
  })

  test('POST /api/weekly-plan — daily values and explicit zero persist without redistribution', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{
        partNumber: PART_42,
        days: [
          { collectDate: '2026-12-15', customerCollectQty: 0 },
          { collectDate: '2026-12-16', customerCollectQty: 40 },
          { collectDate: '2026-12-17', customerCollectQty: 79 },
          { collectDate: '2026-12-19', customerCollectQty: 1 },
        ],
      }],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 201)
    const line = data.lines.find((item: any) => item.partNumber === PART_42)
    assert.equal(line.customerCollectQty, 120)
    assert.deepEqual(line.days.map((day: any) => day.customerCollectQty), [0, 40, 79, 1])
    assert.deepEqual(line.days.map((day: any) => day.plannedKanban), [0, 1, 2, 0])
    assert.deepEqual(line.days.map((day: any) => day.cumulativeQty), [0, 40, 119, 120])
  })

  test('POST /api/weekly-plan — daily values must cover every working date', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{
        partNumber: PART_42,
        days: [{ collectDate: '2026-12-15', customerCollectQty: 100 }],
      }],
    }
    const { status } = await request('POST', '', body, adminToken)
    assert.equal(status, 400)
  })

  test('POST /api/weekly-plan — rejects non-Assy part', async () => {
    await prisma.productionPart.update({ where: { partNumber: PART_44 }, data: { type: 'Sub_Assy' } })
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_44, customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 400)
    assert.ok(data.message.includes('eligible active Assy'))
    await prisma.productionPart.update({ where: { partNumber: PART_44 }, data: { type: 'Assy' } })
  })

  test('POST and GET /api/weekly-plan — valid Assy from multiple mapped lines round-trip', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: PART_42, customerCollectQty: 100 },
        { partNumber: PART_44, customerCollectQty: 200 },
      ],
    }
    const created = await request('POST', '', body, adminToken)
    assert.equal(created.status, 201)
    assert.deepEqual(
      created.data.lines.map((line: any) => line.line).sort(),
      ['Robot G', 'Robot H'],
    )
    const readback = await request('GET', `/${created.data.id}`, undefined, adminToken)
    assert.equal(readback.status, 200)
    assert.deepEqual(
      readback.data.lines.map((line: any) => line.partNumber).sort(),
      [PART_42, PART_44].sort(),
    )
  })

  test('GET and PATCH preserve unchanged Robot G snapshots after Master Part changes', async () => {
    const created = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 100 }],
    }, adminToken)
    const originalLine = created.data.lines[0]
    await prisma.productionPart.update({
      where: { partNumber: PART_42 },
      data: {
        line: 'Robot X',
        process: 'Painting',
        status: 'inactive',
        placeholder: true,
        packaging: 99,
        cycleTime: 88,
      },
    })
    try {
      const loaded = await request('GET', `/${created.data.id}`, undefined, adminToken)
      const loadedLine = loaded.data.lines[0]
      assert.equal(loadedLine.line, 'Robot G')
      assert.equal(loadedLine.qtyPerKanban, 39)
      assert.equal(loadedLine.cycleTimeSeconds, null)
      assert.equal(loadedLine.masterDataStatus, 'MASTER_DATA_MISSING')
      assert.deepEqual(
        loadedLine.days.map((day: any) => day.customerCollectQty),
        originalLine.days.map((day: any) => day.customerCollectQty),
      )

      const edited = await request('PATCH', `/${created.data.id}`, {
        revision: created.data.revision,
        periodStart: '2026-12-15',
        periodEnd: '2026-12-19',
        lines: [{
          partNumber: PART_42,
          days: loadedLine.days.map((day: any) => ({
            collectDate: day.collectDate.slice(0, 10),
            customerCollectQty: day.customerCollectQty,
          })),
        }],
      }, adminToken)
      assert.equal(edited.status, 200)
      assert.equal(edited.data.lines[0].line, 'Robot G')
      assert.equal(edited.data.lines[0].qtyPerKanban, 39)
      assert.equal(edited.data.lines[0].cycleTimeSeconds, null)
      assert.equal(edited.data.lines[0].masterDataStatus, 'MASTER_DATA_MISSING')
      assert.deepEqual(
        edited.data.lines[0].days.map((day: any) => day.customerCollectQty),
        originalLine.days.map((day: any) => day.customerCollectQty),
      )
    } finally {
      await prisma.productionPart.update({
        where: { partNumber: PART_42 },
        data: {
          line: 'Robot G',
          process: 'Welding',
          status: 'active',
          placeholder: false,
          packaging: 39,
          cycleTime: null,
        },
      })
    }
  })

  test('separate draft WPPs may contain the same Part Number and collect dates', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_43, customerCollectQty: 100 }],
    }
    const first = await request('POST', '', body, adminToken)
    const second = await request('POST', '', body, adminToken)
    assert.equal(first.status, 201)
    assert.equal(second.status, 201)
    assert.notEqual(first.data.id, second.data.id)
    assert.deepEqual(
      first.data.lines[0].days.map((day: any) => day.collectDate),
      second.data.lines[0].days.map((day: any) => day.collectDate),
    )
  })

  test('POST /api/weekly-plan — rejects inactive part', async () => {
    await prisma.productionPart.update({
      where: { partNumber: PART_42 },
      data: { status: 'inactive' },
    })
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 400)
    await prisma.productionPart.update({
      where: { partNumber: PART_42 },
      data: { status: 'active' },
    })
  })

  test('POST /api/weekly-plan — rejects duplicate part numbers', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: PART_42, customerCollectQty: 100 },
        { partNumber: PART_42, customerCollectQty: 200 },
      ],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 422)
    assert.ok(data.errors?.some((e: any) => e.message.includes('Duplicate part number')))
  })

  test('POST /api/weekly-plan — rejects invalid dates', async () => {
    const body = {
      periodStart: '2026-12-19',
      periodEnd: '2026-12-15', // reversed
      lines: [{ partNumber: PART_42, customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 422)
  })

  test('POST /api/weekly-plan — rejects zero or negative quantity', async () => {
    for (const qty of [0, -5]) {
      const body = {
        periodStart: '2026-12-15',
        periodEnd: '2026-12-19',
        lines: [{ partNumber: PART_42, customerCollectQty: qty }],
      }
      const { status } = await request('POST', '', body, adminToken)
      assert.equal(status, 422)
    }
  })

  test('GET /api/weekly-plan/:id — admin can get plan detail', async () => {
    // First create a plan
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1170 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)
    const { status, data } = await request('GET', `/${created.id}`, undefined, adminToken)
    assert.equal(status, 200)
    assert.equal(data.id, created.id)
    assert.equal(data.lines.length, 1)
    assert.ok(data.lines[0].days.length > 0)
  })

  test('PATCH /api/weekly-plan/:id — admin can edit draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    const updateBody = {
      revision: created.revision,
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: PART_42, customerCollectQty: 1200 },
        { partNumber: PART_43, customerCollectQty: 300 },
      ],
    }
    const { status, data } = await request('PATCH', `/${created.id}`, updateBody, adminToken)
    assert.equal(status, 200)
    assert.equal(data.lines.length, 2)
    assert.equal(data.revision, 2)
  })

  test('PATCH rejects stale revisions atomically and serializes concurrent edits', async () => {
    const created = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-16',
      notes: 'initial notes',
      lines: [{
        partNumber: PART_42,
        days: [
          { collectDate: '2026-12-15', customerCollectQty: 50 },
          { collectDate: '2026-12-16', customerCollectQty: 50 },
        ],
      }],
    }, adminToken)
    assert.equal(created.status, 201)

    const body = (revision: number, notes: string, firstDay: number, secondDay: number) => ({
      revision,
      periodStart: '2026-12-15',
      periodEnd: '2026-12-16',
      notes,
      lines: [{
        partNumber: PART_42,
        days: [
          { collectDate: '2026-12-15', customerCollectQty: firstDay },
          { collectDate: '2026-12-16', customerCollectQty: secondDay },
        ],
      }],
    })

    const savedByUserB = await request(
      'PATCH',
      `/${created.data.id}`,
      body(created.data.revision, 'User B notes', 120, 80),
      adminToken,
    )
    assert.equal(savedByUserB.status, 200)
    assert.equal(savedByUserB.data.revision, 2)

    const staleUserA = await request(
      'PATCH',
      `/${created.data.id}`,
      body(created.data.revision, 'stale User A notes', 50, 50),
      adminToken,
    )
    assert.equal(staleUserA.status, 409)
    assert.equal(staleUserA.data.code, 'WEEKLY_PLAN_REVISION_CONFLICT')

    let latest = await request('GET', `/${created.data.id}`, undefined, adminToken)
    assert.equal(latest.status, 200)
    assert.equal(latest.data.revision, 2)
    assert.equal(latest.data.notes, 'User B notes')
    assert.deepEqual(latest.data.lines[0].days.map((day: any) => day.customerCollectQty), [120, 80])

    const savedAtLatestRevision = await request(
      'PATCH',
      `/${created.data.id}`,
      body(latest.data.revision, 'latest revision notes', 110, 90),
      adminToken,
    )
    assert.equal(savedAtLatestRevision.status, 200)
    assert.equal(savedAtLatestRevision.data.revision, 3)

    const concurrent = await Promise.all([
      request('PATCH', `/${created.data.id}`, body(3, 'concurrent A', 111, 89), adminToken),
      request('PATCH', `/${created.data.id}`, body(3, 'concurrent B', 112, 88), adminToken),
    ])
    const committed = concurrent.find((response) => response.status === 200)
    const rejected = concurrent.find((response) => response.status === 409)
    assert.ok(committed)
    assert.ok(rejected)
    assert.equal(committed.data.revision, 4)
    assert.equal(rejected.data.code, 'WEEKLY_PLAN_REVISION_CONFLICT')

    latest = await request('GET', `/${created.data.id}`, undefined, adminToken)
    assert.equal(latest.data.revision, 4)
    assert.equal(latest.data.notes, committed.data.notes)
    assert.deepEqual(latest.data.lines[0].days.map((day: any) => day.customerCollectQty), committed.data.lines[0].days.map((day: any) => day.customerCollectQty))
  })

  test('PATCH /api/weekly-plan/:id — refuses to replace persisted allocation day rows', async () => {
    const { data: created } = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }, adminToken)
    const day = await prisma.weeklyProductionPlanDay.findFirstOrThrow({
      where: { line: { planId: created.id } },
    })
    await prisma.weeklyProductionPlanDay.update({
      where: { id: day.id },
      data: { allocationStatus: 'OK' },
    })

    const { status, data } = await request('PATCH', `/${created.id}`, {
      revision: created.revision,
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1200 }],
    }, adminToken)
    assert.equal(status, 409)
    assert.equal(data.message, 'Draft plan has persisted allocation or release data and cannot be edited.')
    const retained = await prisma.weeklyProductionPlanDay.findUniqueOrThrow({ where: { id: day.id } })
    assert.equal(retained.allocationStatus, 'OK')
  })

  test('PATCH /api/weekly-plan/:id — rejects edit on non-draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    // Cancel the plan first
    const { data: cancelled } = await request('POST', `/${created.id}/cancel`, { reason: 'Test cancel ok' }, adminToken)

    const updateBody = {
      revision: cancelled.revision,
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1200 }],
    }
    const { status, data } = await request('PATCH', `/${created.id}`, updateBody, adminToken)
    assert.equal(status, 400)
    assert.equal(data.message, 'Only draft plans can be edited.')
  })

  test('POST /api/weekly-plan/:id/cancel — admin can cancel draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    const { status, data } = await request('POST', `/${created.id}/cancel`, { reason: 'Salah input data' }, adminToken)
    assert.equal(status, 200)
    assert.equal(data.status, 'cancelled')
    assert.equal(data.cancelReason, 'Salah input data')
    assert.ok(data.cancelledAt)
    assert.equal(data.cancelledByName, 'Admin Test')
    assert.equal(data.revision, created.revision + 1)
  })

  test('POST /api/weekly-plan/:id/cancel — reason may be omitted and audit fields persist', async () => {
    const { data: created } = await request('POST', '', {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }, adminToken)
    const { status, data } = await request('POST', `/${created.id}/cancel`, {}, adminToken)
    assert.equal(status, 200)
    assert.equal(data.cancelReason, null)
    assert.ok(data.cancelledAt)
    assert.equal(data.cancelledByName, 'Admin Test')
  })

  test('POST /api/weekly-plan/:id/cancel — rejects cancel on non-draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    // Cancel once
    await request('POST', `/${created.id}/cancel`, { reason: 'First cancel ok' }, adminToken)

    // Try to cancel again
    const { status, data } = await request('POST', `/${created.id}/cancel`, { reason: 'Second cancel ok' }, adminToken)
    assert.equal(status, 400)
    assert.equal(data.message, 'Only draft or approved plans can be cancelled.')
  })

  test('POST /api/weekly-plan/:id/cancel — rejects short reason', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    const { status, data } = await request('POST', `/${created.id}/cancel`, { reason: 'ok' }, adminToken)
    assert.equal(status, 422)
  })

  test('POST /api/weekly-plan — operator forbidden from creating', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: PART_42, customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, operatorToken)
    assert.equal(status, 403)
  })
})
