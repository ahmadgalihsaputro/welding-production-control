import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { PrismaClient } from '@prisma/client'
import { createFixtureScope } from '../helpers/fixtureScope.js'
import { TEST_JWT_SECRET } from '../helpers/testDbGuard.js'
import { startTestServer, type TestServer } from '../helpers/testServer.js'

const prisma = new PrismaClient()
const { prefix } = createFixtureScope('A07')
const partNumber = `${prefix}PART`
const newPartNumber = `${prefix}NEW`
const model = `${prefix}MODEL`
const roles = ['admin', 'leader', 'management', 'operator_assy'] as const
type Role = typeof roles[number]
let server: TestServer

async function request(method: string, path: string, role?: Role, body?: object) {
  const response = await fetch(`${server.baseUrl}/api/master${path}`, {
    method,
    headers: {
      ...(role ? { Authorization: `Bearer ${jwt.sign({ sub: `${prefix}${role}` }, TEST_JWT_SECRET)}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, data: await response.json() }
}

before(async () => {
  server = await startTestServer()
  await prisma.user.createMany({
    data: roles.map((role) => ({
      id: `${prefix}${role}`, employeeId: `${prefix}${role}`, username: `${prefix}${role}`,
      name: role, email: `${prefix}${role}@test.local`, password: 'test-only',
      role, roleLabel: role, area: 'Welding', line: 'Robot G', initials: 'CT',
    })),
  })
  await prisma.productionModel.create({ data: { code: model, name: 'Cycle Time test model' } })
  await prisma.stockItem.create({
    data: { partNumber, description: 'Cycle Time test part', category: 'Assy', location: 'Store Assy' },
  })
  await prisma.productionPart.create({
    data: { partNumber, type: 'Assy', line: 'Robot G', process: 'Welding', models: [model], cycleTime: 60 },
  })
})

after(async () => {
  try {
    await prisma.productionPart.deleteMany({ where: { partNumber: { in: [partNumber, newPartNumber] } } })
    await prisma.stockItem.deleteMany({ where: { partNumber: { in: [partNumber, newPartNumber] } } })
    await prisma.productionModel.deleteMany({ where: { code: model } })
    await prisma.user.deleteMany({ where: { id: { in: roles.map((role) => `${prefix}${role}`) } } })
  } finally {
    try { await server?.close() } finally { await prisma.$disconnect() }
  }
})

test('authenticated roles retain Cycle Time reads, and Admin PATCH stores seconds per PCS', async () => {
  const result = await request('PATCH', `/cycle-time/${partNumber}`, 'admin', { secondsPerPiece: 62.5 })
  assert.equal(result.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.secondsPerPiece, 62.5)
  const stored = await prisma.productionPart.findUniqueOrThrow({ where: { partNumber } })
  assert.equal(stored.cycleTime, 62.5)
  for (const role of roles) {
    const read = await request('GET', '/cycle-time', role)
    assert.equal(read.status, 200)
    assert.equal(read.data.find((row: { partNumber: string }) => row.partNumber === partNumber)?.secondsPerPiece, 62.5)
  }
  assert.equal((await request('GET', '/cycle-time')).status, 401)
})

test('non-Admin Cycle Time writes leave both Part and StockItem unchanged', async () => {
  const where = { partNumber }
  const part = await prisma.productionPart.findUniqueOrThrow({ where })
  const stock = await prisma.stockItem.findUniqueOrThrow({ where })
  for (const role of ['leader', 'management', 'operator_assy', undefined] as const) {
    const expected = role ? 403 : 401
    const dedicated = await request('PATCH', `/cycle-time/${partNumber}`, role, { secondsPerPiece: null })
    assert.equal(dedicated.status, expected)
    const edit = await request('PATCH', `/parts/${partNumber}`, role, { cycleTime: 12, status: 'inactive' })
    assert.equal(edit.status, expected)
    const create = await request('POST', '/parts', role, {
      partNumber: newPartNumber, type: 'Assy', line: 'Robot G', process: 'Welding',
      models: [model], cycleTime: 12,
    })
    assert.equal(create.status, expected)
  }
  assert.deepEqual(await prisma.productionPart.findUniqueOrThrow({ where }), part)
  assert.deepEqual(await prisma.stockItem.findUniqueOrThrow({ where }), stock)
  assert.equal(await prisma.productionPart.findUnique({ where: { partNumber: newPartNumber } }), null)
  assert.equal(await prisma.stockItem.findUnique({ where: { partNumber: newPartNumber } }), null)
})

test('Leader retains ordinary Part writes and the Admin Cycle Time page can save through PATCH Part', async () => {
  const path = `/parts/${partNumber}`
  const before = await prisma.productionPart.findUniqueOrThrow({ where: { partNumber } })
  const leaderEdit = await request('PATCH', path, 'leader', { status: 'inactive' })
  assert.equal(leaderEdit.status, 200, JSON.stringify(leaderEdit.data))
  assert.equal(leaderEdit.data.status, 'inactive')
  assert.equal(leaderEdit.data.cycleTime, before.cycleTime)
  const adminEdit = await request('PATCH', path, 'admin', { cycleTime: 64 })
  assert.equal(adminEdit.status, 200, JSON.stringify(adminEdit.data))
  assert.equal(adminEdit.data.cycleTime, 64)
})
