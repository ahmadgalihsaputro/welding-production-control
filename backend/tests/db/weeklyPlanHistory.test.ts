import '../helpers/testDbGuard.js'

import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { after, before, describe, test } from 'node:test'
import { cleanupWeeklyPlans, createFixtureScope } from '../helpers/fixtureScope.js'
import { planningFixtures } from '../helpers/planningFixtures.js'
import { TEST_JWT_SECRET } from '../helpers/testDbGuard.js'
import { startTestServer, type TestServer } from '../helpers/testServer.js'

const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()
const scope = createFixtureScope('WPP-HISTORY')
const config = planningFixtures(prisma)
const PART_A = `${scope.prefix}A`
const PART_B = `${scope.prefix}B`

let server: TestServer
let adminId: string
let adminToken: string
let leaderToken: string
let createdWorkAreaId: string | undefined

interface ApiResult {
  status: number
  data: any
}

async function request(method: string, path: string, body?: unknown, token = adminToken): Promise<ApiResult> {
  const response = await fetch(`${server.baseUrl}/api/weekly-plan${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (method === 'POST' && path === '' && response.status === 201) scope.recordPlan(data.id)
  return { status: response.status, data }
}

async function createPlan() {
  const { status, data } = await request('POST', '', {
    periodStart: '2026-12-21',
    periodEnd: '2026-12-23',
    notes: 'Catatan awal',
    lines: [{
      partNumber: PART_A,
      days: [
        { collectDate: '2026-12-21', customerCollectQty: 100 },
        { collectDate: '2026-12-22', customerCollectQty: 50 },
        { collectDate: '2026-12-23', customerCollectQty: 25 },
      ],
    }],
  })
  assert.equal(status, 201, JSON.stringify(data))
  return data
}

describe('Weekly Plan revision history', () => {
  before(async () => {
    server = await startTestServer()
    const password = await bcrypt.hash('history-test-password', 10)
    const admin = await prisma.user.create({
      data: {
        employeeId: `${scope.prefix}ADMIN`,
        username: `${scope.prefix}admin`,
        name: 'History Admin',
        password,
        role: 'admin',
        roleLabel: 'Administrator',
        area: 'Welding',
        line: 'Robot G',
        status: 'active',
        initials: 'HA',
      },
    })
    const leader = await prisma.user.create({
      data: {
        employeeId: `${scope.prefix}LEADER`,
        username: `${scope.prefix}leader`,
        name: 'History Leader',
        password,
        role: 'leader',
        roleLabel: 'Leader',
        area: 'Welding',
        line: 'Robot G',
        status: 'active',
        initials: 'HL',
      },
    })
    adminId = admin.id
    adminToken = jwt.sign({ sub: admin.id }, TEST_JWT_SECRET, { expiresIn: '1h' })
    leaderToken = jwt.sign({ sub: leader.id }, TEST_JWT_SECRET, { expiresIn: '1h' })

    const area = await prisma.workArea.findUnique({
      where: { line_type_process: { line: 'Robot G', type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    if (!area) {
      const created = await prisma.workArea.create({
        data: { label: `${scope.prefix}Robot G`, line: 'Robot G', type: 'Assy', process: 'Welding' },
        select: { id: true },
      })
      createdWorkAreaId = created.id
    }
    await prisma.stockItem.createMany({
      data: [
        { partNumber: PART_A, category: 'Assy', location: 'Store Assy', description: 'History part A', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
        { partNumber: PART_B, category: 'Assy', location: 'Store Assy', description: 'History part B', store: 100, safetyStock: 10, maxStore: 500, packaging: 10 },
      ],
    })
    await prisma.productionPart.createMany({
      data: [
        { partNumber: PART_A, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 10, cycleTime: 10, status: 'active' },
        { partNumber: PART_B, line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-B'], packaging: 10, cycleTime: 10, status: 'active' },
      ],
    })
    await config.calendar({ workdays: [1, 2, 3, 4, 5, 6], holidays: [] })
  })

  after(async () => {
    try {
      await cleanupWeeklyPlans(prisma, scope)
      await prisma.productionPart.deleteMany({ where: { partNumber: { startsWith: scope.prefix } } })
      await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: scope.prefix } } })
      await prisma.user.deleteMany({ where: { id: { in: [adminId].filter(Boolean) } } })
      await prisma.user.deleteMany({ where: { username: `${scope.prefix}leader` } })
      if (createdWorkAreaId) await prisma.workArea.deleteMany({ where: { id: createdWorkAreaId } })
    } finally {
      try { await config.restore() } finally {
        await prisma.$disconnect()
        await server?.close()
      }
    }
  })

  test('history records changed values by revision, pages newest-first, and stays Admin-only', async () => {
    const plan = await createPlan()
    const initial = await request('GET', `/${plan.id}/history?page=1&take=20`)
    assert.equal(initial.status, 200, JSON.stringify(initial.data))
    assert.deepEqual([initial.data.page, initial.data.take, initial.data.total], [1, 20, 1])
    assert.equal(initial.data.items[0].revision, 1)
    assert.equal(initial.data.items[0].action, 'create')
    assert.equal(initial.data.items[0].actorId, adminId)
    assert.equal(initial.data.items[0].actorName, 'History Admin')
    assert.ok(Number.isFinite(Date.parse(initial.data.items[0].occurredAt)))

    const firstEdit = await request('PATCH', `/${plan.id}`, {
      revision: 1,
      periodStart: '2026-12-21',
      periodEnd: '2026-12-23',
      notes: 'Catatan diperbarui',
      lines: [{
        partNumber: PART_A,
        days: [
          { collectDate: '2026-12-21', customerCollectQty: 72 },
          { collectDate: '2026-12-22', customerCollectQty: 50 },
          { collectDate: '2026-12-23', customerCollectQty: 25 },
        ],
      }],
    })
    assert.equal(firstEdit.status, 200, JSON.stringify(firstEdit.data))

    const secondEdit = await request('PATCH', `/${plan.id}`, {
      revision: 2,
      periodStart: '2026-12-22',
      periodEnd: '2026-12-24',
      notes: 'Catatan diperbarui',
      lines: [
        {
          partNumber: PART_A,
          days: [
            { collectDate: '2026-12-22', customerCollectQty: 50 },
            { collectDate: '2026-12-23', customerCollectQty: 25 },
            { collectDate: '2026-12-24', customerCollectQty: 25 },
          ],
        },
        {
          partNumber: PART_B,
          days: [
            { collectDate: '2026-12-22', customerCollectQty: 10 },
            { collectDate: '2026-12-23', customerCollectQty: 10 },
            { collectDate: '2026-12-24', customerCollectQty: 10 },
          ],
        },
      ],
    })
    assert.equal(secondEdit.status, 200, JSON.stringify(secondEdit.data))

    const thirdEdit = await request('PATCH', `/${plan.id}`, {
      revision: 3,
      periodStart: '2026-12-22',
      periodEnd: '2026-12-24',
      notes: 'Catatan diperbarui',
      lines: [{
        partNumber: PART_A,
        days: [
          { collectDate: '2026-12-22', customerCollectQty: 50 },
          { collectDate: '2026-12-23', customerCollectQty: 25 },
          { collectDate: '2026-12-24', customerCollectQty: 25 },
        ],
      }],
    })
    assert.equal(thirdEdit.status, 200, JSON.stringify(thirdEdit.data))

    const pageOne = await request('GET', `/${plan.id}/history?page=1&take=2`)
    assert.equal(pageOne.status, 200)
    assert.deepEqual(pageOne.data.items.map((event: any) => event.revision), [4, 3])
    assert.equal(pageOne.data.total, 4)
    const pageTwo = await request('GET', `/${plan.id}/history?page=2&take=2`)
    assert.deepEqual(pageTwo.data.items.map((event: any) => event.revision), [2, 1])

    const firstEditEvent = pageTwo.data.items[0]
    assert.deepEqual(
      firstEditEvent.changes.fields.filter((change: any) => change.field.includes('.days.')).map((change: any) => change.field),
      [`lines.${PART_A}.days.2026-12-21.customerCollectQty`],
    )
    assert.deepEqual(firstEditEvent.changes.fields.find((change: any) => change.field === 'notes'), {
      field: 'notes',
      before: 'Catatan awal',
      after: 'Catatan diperbarui',
    })
    assert.deepEqual(firstEditEvent.changes.fields.find((change: any) => change.field.includes('.days.')), {
      field: `lines.${PART_A}.days.2026-12-21.customerCollectQty`,
      before: 100,
      after: 72,
    })
    const addPartChange = pageOne.data.items.find((event: any) => event.revision === 3)
      .changes.fields.find((change: any) => change.field.startsWith(`lines.${PART_B}.`))
    assert.equal(addPartChange.before, null)
    assert.equal(addPartChange.after, 10)
    const removePartChange = pageOne.data.items.find((event: any) => event.revision === 4)
      .changes.fields.find((change: any) => change.field.startsWith(`lines.${PART_B}.`))
    assert.equal(removePartChange.before, 10)
    assert.equal(removePartChange.after, null)
    assert.ok(pageOne.data.items.find((event: any) => event.revision === 3)
      .changes.fields.some((change: any) => change.field === 'periodStart'))

    const previewBefore = (await request('GET', `/${plan.id}/history?page=1&take=20`)).data.total
    await request('POST', `/${plan.id}/calculate`)
    const previewAfter = (await request('GET', `/${plan.id}/history?page=1&take=20`)).data.total
    assert.equal(previewAfter, previewBefore)

    const staleEdit = await request('PATCH', `/${plan.id}`, {
      revision: 3,
      periodStart: '2026-12-22',
      periodEnd: '2026-12-24',
      lines: [{
        partNumber: PART_A,
        days: [
          { collectDate: '2026-12-22', customerCollectQty: 50 },
          { collectDate: '2026-12-23', customerCollectQty: 25 },
          { collectDate: '2026-12-24', customerCollectQty: 25 },
        ],
      }],
    })
    assert.equal(staleEdit.status, 409)
    assert.equal((await request('GET', `/${plan.id}/history?page=1&take=20`)).data.total, previewBefore)

    const concurrentBody = (notes: string) => ({
      revision: 4,
      periodStart: '2026-12-22',
      periodEnd: '2026-12-24',
      notes,
      lines: [{
        partNumber: PART_A,
        days: [
          { collectDate: '2026-12-22', customerCollectQty: 50 },
          { collectDate: '2026-12-23', customerCollectQty: 25 },
          { collectDate: '2026-12-24', customerCollectQty: 25 },
        ],
      }],
    })
    const concurrentEdits = await Promise.all([
      request('PATCH', `/${plan.id}`, concurrentBody('Edit bersamaan A')),
      request('PATCH', `/${plan.id}`, concurrentBody('Edit bersamaan B')),
    ])
    assert.deepEqual(concurrentEdits.map((edit) => edit.status).sort(), [200, 409])
    const afterConcurrentEdits = await request('GET', `/${plan.id}/history?page=1&take=20`)
    assert.equal(afterConcurrentEdits.data.total, 5)
    assert.deepEqual(afterConcurrentEdits.data.items.map((event: any) => event.revision), [5, 4, 3, 2, 1])
    assert.equal(new Set(afterConcurrentEdits.data.items.map((event: any) => event.revision)).size, 5)

    const cancelled = await request('POST', `/${plan.id}/cancel`, { reason: 'Dibatalkan oleh Admin' })
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data))
    const cancelledHistory = await request('GET', `/${plan.id}/history?page=1&take=1`)
    assert.equal(cancelledHistory.data.total, 6)
    assert.equal(cancelledHistory.data.items[0].action, 'cancel')
    assert.equal(cancelledHistory.data.items[0].actorId, adminId)
    assert.equal(cancelledHistory.data.items[0].changes.summary.reason, 'Dibatalkan oleh Admin')

    const current = await request('GET', `/${plan.id}`)
    assert.equal(current.data.status, 'cancelled')
    assert.equal(current.data.cancelReason, 'Dibatalkan oleh Admin')
    assert.equal(current.data.createdByName, 'History Admin')
    await prisma.weeklyPlanHistoryEvent.deleteMany({ where: { planId: plan.id } })
    const legacyHistory = await request('GET', `/${plan.id}/history?page=1&take=20`)
    assert.deepEqual(legacyHistory.data, { items: [], page: 1, take: 20, total: 0 })
    const legacyPlan = await request('GET', `/${plan.id}`)
    assert.equal(legacyPlan.data.status, 'cancelled')
    assert.equal(legacyPlan.data.cancelReason, 'Dibatalkan oleh Admin')
    const denied = await request('GET', `/${plan.id}/history`, undefined, leaderToken)
    assert.equal(denied.status, 403)
  })
})
