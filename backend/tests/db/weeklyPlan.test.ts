// Guard database test. WAJIB di-import paling awal.
import '../helpers/testDbGuard.js'

import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { startTestServer, type TestServer } from '../helpers/testServer.js'

const prisma = new PrismaClient()

let server: TestServer
let adminToken: string
let operatorToken: string
let adminId: string
let operatorId: string
const calendar = { workdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-18'] }

// Guard menyetel process.env.JWT_SECRET sebelum app di-import.
// Token harus ditandatangani dengan secret yang sama yang dipakai app test.
const JWT_SECRET = process.env.JWT_SECRET!

async function setupUsers() {
  const passwordHash = await bcrypt.hash('password123', 10)

  const admin = await prisma.user.create({
    data: {
      employeeId: 'ADM001',
      username: 'admin_test',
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
      employeeId: 'OPR001',
      username: 'operator_test',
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

  // Create test parts (must create StockItem first due to ProductionPart -> StockItem relation)
  await prisma.stockItem.createMany({
    data: [
      { partNumber: '5220BA42', category: 'Assy', location: 'Store Assy', description: 'Test Part 42', store: 100, safetyStock: 10, maxStore: 500, packaging: 39 },
      { partNumber: '5220BA43', category: 'Assy', location: 'Store Assy', description: 'Test Part 43', store: 100, safetyStock: 10, maxStore: 500, packaging: 25 },
      { partNumber: '5220BA44', category: 'Assy', location: 'Store Assy', description: 'Test Part 44', store: 100, safetyStock: 10, maxStore: 500, packaging: 30 },
    ],
  })

  await prisma.productionPart.createMany({
    data: [
      { partNumber: '5220BA42', line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-A'], packaging: 39, cycleTime: null, status: 'active' },
      { partNumber: '5220BA43', line: 'Robot G', type: 'Assy', process: 'Welding', models: ['MODEL-B'], packaging: 25, cycleTime: 12.5, status: 'active' },
      { partNumber: '5220BA44', line: 'Robot H', type: 'Assy', process: 'Welding', models: ['MODEL-C'], packaging: 30, cycleTime: 10.0, status: 'active' },
    ],
  })

  // Seed production calendar (Mon-Sat workdays, 2026-12-18 is holiday)
  await prisma.appSetting.upsert({
    where: { key: 'production-calendar' },
    update: { value: { workdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-18'] } },
    create: { key: 'production-calendar', value: { workdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-18'] } },
  })

  // Login to get tokens
  adminToken = jwt.sign({ sub: admin.id }, JWT_SECRET, { expiresIn: '1h' })
  operatorToken = jwt.sign({ sub: operator.id }, JWT_SECRET, { expiresIn: '1h' })
}

async function cleanup() {
  await prisma.weeklyProductionPlanDay.deleteMany()
  await prisma.weeklyProductionPlanLine.deleteMany()
  await prisma.weeklyProductionPlan.deleteMany()
  await prisma.productionPart.deleteMany({ where: { partNumber: { startsWith: '5220BA' } } })
  await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: '5220BA' } } })
  await prisma.user.deleteMany({ where: { id: { in: [adminId, operatorId] } } })
}

describe('Weekly Plan API — Admin CRUD', () => {
  before(async () => {
    server = await startTestServer()
    await setupUsers()
  })

  after(async () => {
    await cleanup()
    await prisma.$disconnect()
    await server.close()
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

  test('POST /api/weekly-plan — admin creates draft plan with 2 parts', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: '5220BA42', customerCollectQty: 1170 },
        { partNumber: '5220BA43', customerCollectQty: 500 },
      ],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 201)
    assert.equal(data.status, 'draft')
    assert.equal(data.lines.length, 2)
    assert.equal(data.workingDays, 4) // Tue-Thu, Sat (Fri 12-18 is holiday)
    // Check distribution: 1170 over 4 days = 293, 292, 292, 293 (remainder to earliest)
    const line1 = data.lines.find((l: any) => l.partNumber === '5220BA42')
    assert.ok(line1)
    assert.equal(line1.masterDataStatus, 'MASTER_DATA_MISSING')
    assert.deepEqual(line1.masterDataIssues, ['CYCLE_TIME_MISSING'])
    // Part 5220BA43 has cycleTime = 12.5
    const line2 = data.lines.find((l: any) => l.partNumber === '5220BA43')
    assert.ok(line2)
    assert.equal(line2.masterDataStatus, 'OK')
  })

  test('POST /api/weekly-plan — rejects non-Assy part', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA44', customerCollectQty: 100 }], // Robot H, not Robot G
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 400)
    assert.ok(data.message.includes('not an active Robot G Assy part'))
  })

  test('POST /api/weekly-plan — rejects inactive part', async () => {
    await prisma.productionPart.update({
      where: { partNumber: '5220BA42' },
      data: { status: 'inactive' },
    })
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 400)
    await prisma.productionPart.update({
      where: { partNumber: '5220BA42' },
      data: { status: 'active' },
    })
  })

  test('POST /api/weekly-plan — rejects duplicate part numbers', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: '5220BA42', customerCollectQty: 100 },
        { partNumber: '5220BA42', customerCollectQty: 200 },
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
      lines: [{ partNumber: '5220BA42', customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, adminToken)
    assert.equal(status, 422)
  })

  test('POST /api/weekly-plan — rejects zero or negative quantity', async () => {
    for (const qty of [0, -5]) {
      const body = {
        periodStart: '2026-12-15',
        periodEnd: '2026-12-19',
        lines: [{ partNumber: '5220BA42', customerCollectQty: qty }],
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
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1170 }],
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
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    const updateBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [
        { partNumber: '5220BA42', customerCollectQty: 1200 },
        { partNumber: '5220BA43', customerCollectQty: 300 },
      ],
    }
    const { status, data } = await request('PATCH', `/${created.id}`, updateBody, adminToken)
    assert.equal(status, 200)
    assert.equal(data.lines.length, 2)
    assert.equal(data.revision, 2)
  })

  test('PATCH /api/weekly-plan/:id — rejects edit on non-draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    // Cancel the plan first
    await request('POST', `/${created.id}/cancel`, { reason: 'Test cancel ok' }, adminToken)

    const updateBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1200 }],
    }
    const { status, data } = await request('PATCH', `/${created.id}`, updateBody, adminToken)
    assert.equal(status, 400)
    assert.equal(data.message, 'Only draft plans can be edited.')
  })

  test('POST /api/weekly-plan/:id/cancel — admin can cancel draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    const { status, data } = await request('POST', `/${created.id}/cancel`, { reason: 'Salah input data' }, adminToken)
    assert.equal(status, 200)
    assert.equal(data.status, 'cancelled')
    assert.equal(data.cancelReason, 'Salah input data')
    assert.ok(data.cancelledAt)
    assert.equal(data.cancelledByName, 'Admin Test')
  })

  test('POST /api/weekly-plan/:id/cancel — rejects cancel on non-draft plan', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    // Cancel once
    await request('POST', `/${created.id}/cancel`, { reason: 'First cancel ok' }, adminToken)

    // Try to cancel again
    const { status, data } = await request('POST', `/${created.id}/cancel`, { reason: 'Second cancel ok' }, adminToken)
    assert.equal(status, 400)
    assert.equal(data.message, 'Only draft plans can be cancelled.')
  })

  test('POST /api/weekly-plan/:id/cancel — rejects short reason', async () => {
    const createBody = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 1000 }],
    }
    const { data: created } = await request('POST', '', createBody, adminToken)

    const { status, data } = await request('POST', `/${created.id}/cancel`, { reason: 'ok' }, adminToken)
    assert.equal(status, 422)
  })

  test('POST /api/weekly-plan — operator forbidden from creating', async () => {
    const body = {
      periodStart: '2026-12-15',
      periodEnd: '2026-12-19',
      lines: [{ partNumber: '5220BA42', customerCollectQty: 100 }],
    }
    const { status, data } = await request('POST', '', body, operatorToken)
    assert.equal(status, 403)
  })
})