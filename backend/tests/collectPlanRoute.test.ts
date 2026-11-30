import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { after, before, test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=public'
process.env.JWT_SECRET ??= 'collect-plan-route-test-secret'

const { default: productionRoutes } = await import('../src/routes/production.js')
const { errorHandler, notFoundHandler } = await import('../src/middleware/error.js')
const { prisma } = await import('../src/lib/prisma.js')

const QTY_PER_KANBAN = 20
const COLLECT_DATE = '2026-12-01'

type Role = 'admin' | 'leader' | 'management' | 'operator_assy'
type TestUser = { id: string; token: string }

interface Fixture {
  partNumber: string
  line: string
  model: string
  storeLocation: string
  users: Record<'admin' | 'leader' | 'management' | 'operator', TestUser>
  input(overrides?: Record<string, unknown>): Record<string, unknown>
}

let server: Server
let baseUrl: string

before(async () => {
  const app = express()
  app.use(express.json())
  app.use('/api/production', productionRoutes)
  app.use(notFoundHandler)
  app.use(errorHandler)
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
  })
  const address = server.address() as AddressInfo
  baseUrl = `http://127.0.0.1:${address.port}`
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
  await prisma.$disconnect()
})

function dateKey(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`)
}

async function createUser(role: Role, suffix: string): Promise<TestUser> {
  const tag = role.toUpperCase()
  const user = await prisma.user.create({
    data: {
      employeeId: `T6E-${tag}-${suffix}`,
      username: `T6U-${tag}-${suffix}`,
      name: `Task 6 ${tag}`,
      password: 'test-password',
      role,
      roleLabel: tag,
      area: `T6-AREA-${suffix}`,
      line: `T6-LINE-${suffix}`,
      initials: 'T6',
    },
  })
  return {
    id: user.id,
    token: jwt.sign({ sub: user.id }, process.env.JWT_SECRET!, { expiresIn: '5m' }),
  }
}

async function createFixture(): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()
  const partNumber = `T6${suffix}`
  const line = `T6-LINE-${suffix}`
  const model = `T6-M-${suffix}`
  const storeLocation = `T6-STORE-${suffix}`

  await prisma.inventoryLocation.create({
    data: {
      code: storeLocation,
      name: `Task 6 store ${suffix}`,
      type: 'Store',
      line,
      status: 'active',
    },
  })
  await prisma.stockItem.create({
    data: {
      partNumber,
      description: `Task 6 part ${suffix}`,
      category: 'Assy',
      store: 0,
      packaging: QTY_PER_KANBAN,
      location: storeLocation,
    },
  })
  await prisma.productionPart.create({
    data: {
      partNumber,
      line,
      type: 'Assy',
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

  const users = {
    admin: await createUser('admin', suffix),
    leader: await createUser('leader', suffix),
    management: await createUser('management', suffix),
    operator: await createUser('operator_assy', suffix),
  }

  return {
    partNumber,
    line,
    model,
    storeLocation,
    users,
    input: (overrides = {}) => ({
      collectDate: COLLECT_DATE,
      deliveryDate: '2026-12-02',
      period: 3,
      collectShift: 1,
      line,
      partNumber,
      planPcs: 41,
      note: 'Task 6 plan',
      ...overrides,
    }),
  }
}

async function createAlternatePart(fixture: Fixture, qtyPerKanban: number) {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()
  const partNumber = `T6A${suffix}`
  const model = `T6-AM-${suffix}`
  const storeLocation = `T6-ASTORE-${suffix}`

  await prisma.inventoryLocation.create({
    data: {
      code: storeLocation,
      name: `Task 6 alt store ${suffix}`,
      type: 'Store',
      line: fixture.line,
      status: 'active',
    },
  })
  await prisma.stockItem.create({
    data: {
      partNumber,
      description: `Task 6 alt part ${suffix}`,
      category: 'Assy',
      store: 0,
      packaging: qtyPerKanban,
      location: storeLocation,
    },
  })
  await prisma.productionPart.create({
    data: {
      partNumber,
      line: fixture.line,
      type: 'Assy',
      process: 'WELD',
      models: [model],
      packaging: qtyPerKanban,
      status: 'active',
    },
  })
  await prisma.kanbanPartConfig.create({
    data: {
      partNumber,
      model,
      quantity: qtyPerKanban,
      storeLocation,
      kanbanType: 'KD',
      nextProcess: 'PAINT',
    },
  })
  return { partNumber, model, storeLocation, qtyPerKanban }
}

async function cleanupAlternatePart(partNumber: string, storeLocation: string): Promise<void> {
  await prisma.collectPlan.deleteMany({ where: { partNumber } })
  await prisma.kanbanPartConfig.deleteMany({ where: { partNumber } })
  await prisma.productionPart.deleteMany({ where: { partNumber } })
  await prisma.stockItem.deleteMany({ where: { partNumber } })
  await prisma.inventoryLocation.deleteMany({ where: { code: storeLocation } })
}

async function cleanupFixture(fixture: Fixture): Promise<void> {
  await prisma.collectPlan.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.user.deleteMany({
    where: { id: { in: Object.values(fixture.users).map((user) => user.id) } },
  })
  await prisma.kanbanPartConfig.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.productionPart.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.stockItem.deleteMany({ where: { partNumber: fixture.partNumber } })
  await prisma.inventoryLocation.deleteMany({ where: { code: fixture.storeLocation } })
}

async function withFixture(run: (fixture: Fixture) => Promise<void>): Promise<void> {
  const fixture = await createFixture()
  try {
    await run(fixture)
  } finally {
    await cleanupFixture(fixture)
  }
}

async function request(
  method: string,
  path: string,
  options: { token?: string; body?: Record<string, unknown> } = {},
): Promise<{ status: number; body: any }> {
  const response = await fetch(`${baseUrl}/api/production${path}`, {
    method,
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

test('POST /collect-plans derives model, planKanban, and qty snapshot from master data', async () => {
  await withFixture(async (fixture) => {
    const response = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input())
    assert.equal(response.status, 201, JSON.stringify(response.body))
    assert.equal(response.body.partNumber, fixture.partNumber)
    assert.equal(response.body.model, fixture.model)
    assert.equal(response.body.planPcs, 41)
    assert.equal(response.body.plannedPcs, 41)
    assert.equal(response.body.planKanban, 3)
    assert.equal(response.body.plannedKanban, 3)
    assert.equal(response.body.qtyPerKanbanAtPlan, QTY_PER_KANBAN)
    assert.equal(response.body.remainingPcs, 41)
    assert.equal(response.body.remainingKanban, 3)
    assert.equal(response.body.overPcs, 0)
    assert.equal(response.body.overKanban, 0)

    const stored = await prisma.collectPlan.findUniqueOrThrow({ where: { id: response.body.id } })
    assert.equal(stored.qtyPerKanbanAtPlan, QTY_PER_KANBAN)
    assert.equal(stored.planKanban, 3)
    assert.equal(stored.model, fixture.model)
  })
})

test('POST /collect-plans/preview derives planKanban from master qty', async () => {
  await withFixture(async (fixture) => {
    const response = await requestCall('POST', '/collect-plans/preview', fixture.users.leader.token, {
      partNumber: fixture.partNumber,
      planPcs: 41,
    })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.equal(response.body.partNumber, fixture.partNumber)
    assert.equal(response.body.model, fixture.model)
    assert.equal(response.body.planPcs, 41)
    assert.equal(response.body.qtyPerKanbanMaster, QTY_PER_KANBAN)
    assert.equal(response.body.planKanban, 3)
  })
})

test('POST /collect-plans returns 409 for duplicate unique key', async () => {
  await withFixture(async (fixture) => {
    const first = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input())
    assert.equal(first.status, 201, JSON.stringify(first.body))
    const second = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input())
    assert.equal(second.status, 409, JSON.stringify(second.body))
    assert.equal(await prisma.collectPlan.count({ where: { partNumber: fixture.partNumber } }), 1)
  })
})

test('GET /collect-plans returns planned, scanned, remaining, and over summary', async () => {
  await withFixture(async (fixture) => {
    await prisma.collectPlan.create({
      data: {
        collectDate: dateKey('2026-12-03'),
        collectShift: 2,
        line: fixture.line,
        partNumber: fixture.partNumber,
        model: fixture.model,
        planPcs: 40,
        planKanban: 2,
        qtyPerKanbanAtPlan: QTY_PER_KANBAN,
        scannedPcs: 25,
        scannedKanban: 1,
        overPcs: 5,
        overKanban: 1,
        status: 'active',
        createdBy: fixture.users.admin.id,
      },
    })

    const response = await requestCall('GET', '/collect-plans', fixture.users.management.token)
    assert.equal(response.status, 200, JSON.stringify(response.body))
    const item = response.body.find((plan: any) => plan.partNumber === fixture.partNumber)
    assert.ok(item, 'created plan must appear in list')
    assert.equal(item.plannedPcs, 40)
    assert.equal(item.plannedKanban, 2)
    assert.equal(item.scannedPcs, 25)
    assert.equal(item.scannedKanban, 1)
    assert.equal(item.remainingPcs, 15)
    assert.equal(item.remainingKanban, 1)
    assert.equal(item.overPcs, 5)
    assert.equal(item.overKanban, 1)
  })
})

test('PATCH /collect-plans/:id preserves qty snapshot when planPcs changes', async () => {
  await withFixture(async (fixture) => {
    const created = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input({ planPcs: 20 }))
    assert.equal(created.status, 201, JSON.stringify(created.body))

    const patched = await requestCall('PATCH', `/collect-plans/${created.body.id}`, fixture.users.leader.token, {
      planPcs: 60,
    })
    assert.equal(patched.status, 200, JSON.stringify(patched.body))
    assert.equal(patched.body.planPcs, 60)
    assert.equal(patched.body.planKanban, 1)
    assert.equal(patched.body.qtyPerKanbanAtPlan, QTY_PER_KANBAN)

    const stored = await prisma.collectPlan.findUniqueOrThrow({ where: { id: created.body.id } })
    assert.equal(stored.planKanban, 1)
    assert.equal(stored.qtyPerKanbanAtPlan, QTY_PER_KANBAN)
  })
})

test('PATCH /collect-plans/:id derives new master snapshot when partNumber changes', async () => {
  await withFixture(async (fixture) => {
    const alternate = await createAlternatePart(fixture, 10)
    try {
      const created = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input({ planPcs: 20 }))
      assert.equal(created.status, 201, JSON.stringify(created.body))

      const patched = await requestCall('PATCH', `/collect-plans/${created.body.id}`, fixture.users.admin.token, {
        partNumber: alternate.partNumber,
      })
      assert.equal(patched.status, 200, JSON.stringify(patched.body))
      assert.equal(patched.body.partNumber, alternate.partNumber)
      assert.equal(patched.body.model, alternate.model)
      assert.equal(patched.body.qtyPerKanbanAtPlan, 10)
      assert.equal(patched.body.planKanban, 2)

      const stored = await prisma.collectPlan.findUniqueOrThrow({ where: { id: created.body.id } })
      assert.equal(stored.partNumber, alternate.partNumber)
      assert.equal(stored.qtyPerKanbanAtPlan, 10)
      assert.equal(stored.planKanban, 2)
    } finally {
      await cleanupAlternatePart(alternate.partNumber, alternate.storeLocation)
    }
  })
})

test('PATCH /collect-plans/:id recalculates kanban only with explicit rule', async () => {
  await withFixture(async (fixture) => {
    const created = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input({ planPcs: 20 }))
    assert.equal(created.status, 201, JSON.stringify(created.body))

    await prisma.kanbanPartConfig.update({
      where: { partNumber_model: { partNumber: fixture.partNumber, model: fixture.model } },
      data: { quantity: 10 },
    })
    await prisma.productionPart.update({ where: { partNumber: fixture.partNumber }, data: { packaging: 10 } })
    await prisma.stockItem.update({ where: { partNumber: fixture.partNumber }, data: { packaging: 10 } })

    const patched = await requestCall('PATCH', `/collect-plans/${created.body.id}`, fixture.users.admin.token, {
      planPcs: 25,
      recalculateKanban: true,
    })
    assert.equal(patched.status, 200, JSON.stringify(patched.body))
    assert.equal(patched.body.planKanban, 3)
    assert.equal(patched.body.qtyPerKanbanAtPlan, 10)
  })
})

test('DELETE /collect-plans/:id removes a plan', async () => {
  await withFixture(async (fixture) => {
    const created = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input())
    assert.equal(created.status, 201, JSON.stringify(created.body))

    const deleted = await requestCall('DELETE', `/collect-plans/${created.body.id}`, fixture.users.leader.token)
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body))
    assert.equal(deleted.body.ok, true)
    assert.equal(await prisma.collectPlan.count({ where: { partNumber: fixture.partNumber } }), 0)
  })
})

test('GET /collect-plans rejects operator role', async () => {
  await withFixture(async (fixture) => {
    const response = await requestCall('GET', '/collect-plans', fixture.users.operator.token)
    assert.equal(response.status, 403, JSON.stringify(response.body))
  })
})

test('POST /collect-plans rejects management role', async () => {
  await withFixture(async (fixture) => {
    const response = await requestCall('POST', '/collect-plans', fixture.users.management.token, fixture.input())
    assert.equal(response.status, 403, JSON.stringify(response.body))
  })
})

test('POST /collect-plans rejects collectShift outside 1 and 2', async () => {
  await withFixture(async (fixture) => {
    const response = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input({ collectShift: 3 }))
    assert.equal(response.status, 422, JSON.stringify(response.body))
  })
})

test('POST /collect-plans rejects non-positive planPcs', async () => {
  await withFixture(async (fixture) => {
    const response = await requestCall('POST', '/collect-plans', fixture.users.admin.token, fixture.input({ planPcs: 0 }))
    assert.equal(response.status, 422, JSON.stringify(response.body))
  })
})

async function requestCall(
  method: string,
  path: string,
  token: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; body: any }> {
  return request(method, path, { token, body })
}
