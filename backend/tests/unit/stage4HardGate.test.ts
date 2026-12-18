import assert from 'node:assert/strict'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { after, before, test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'

const secret = 'stage4-http-unit-test'
let populatedPreview = false
let shiftConfigValid = true
const fixture = {
  transactions: 0,
  user: {
    findUnique: async ({ where }: { where: { id: string } }) => ({
      id: where.id, role: where.id, status: 'active', workAreas: [], partSkills: [],
      shiftMode: 'non_shift',
    }),
  },
  $transaction: () => {
    fixture.transactions++
    throw new Error('Unexpected DB transaction')
  },
  weeklyProductionPlan: {
    findUniqueOrThrow: async () => ({
      id: 'plan', planNumber: 'WPP-TEST', status: 'draft',
      lines: populatedPreview ? [{
        id: 'line', partNumber: 'PART', customerCollectQty: 20, qtyPerKanban: 10,
         part: { cycleTime: 60, packaging: 10 },
        days: [{ id: 'day', lineId: 'line', collectDate: new Date('2026-12-14'), customerCollectQty: 20 }],
      }] : [],
    }),
  },
  shiftConfig: { findMany: async () => populatedPreview ? [
    { name: 'Shift 1', workHours: 8, maxOvertimeMinutes: shiftConfigValid ? 200 : 9, operatorCount: 1 },
    { name: 'Shift 2', workHours: 7, maxOvertimeMinutes: 150, operatorCount: 1 },
  ] : [] },
  appSetting: { findUnique: async () => populatedPreview
    ? { value: { workdays: [1, 2, 3, 4, 5], holidays: [] } }
    : null },
}
Object.assign(globalThis, { stage4HttpFixture: fixture })
const prismaMock = 'data:text/javascript,export const prisma = globalThis.stage4HttpFixture; export class PrismaClient { constructor() { return prisma } }'
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/prisma.js') ||
        (specifier === '@prisma/client' && context.parentURL?.endsWith('/services/productionPlanning.service.ts'))) {
      return { url: prismaMock, shortCircuit: true }
    }
    if (specifier === '../config/env.js' && context.parentURL?.endsWith('/middleware/auth.ts')) {
      return {
        url: `data:text/javascript,export const env = { jwtSecret: '${secret}' }`,
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})
const { default: router } = await import('../../src/routes/weeklyPlan.js')
const { evaluateShiftConfig } = await import('../../src/services/productionPlanning.service.js')

const app = express()
app.use(express.json())
app.use('/api/weekly-plan', router)
let server: ReturnType<typeof app.listen>
let baseUrl: string

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  baseUrl = `http://127.0.0.1:${address.port}/api/weekly-plan/plan`
})

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  hook.deregister()
  Reflect.deleteProperty(globalThis, 'stage4HttpFixture')
})

function request(path: string, role = 'admin') {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub: role }, secret)}`,
    },
    body: JSON.stringify({ releaseReason: 'Unit test replay', releaseKey: 'same-key' }),
  })
}

for (const path of [
  '/calculate?persist=1',
  '/calculate?persistOverwrite=1',
  '/calculate?persist=1&persistOverwrite=1',
  '/approve',
  '/release',
]) {
  test(`Admin ${path} mendapat 423 sebelum transaksi`, async () => {
    const transactionsBefore = fixture.transactions
    const res = await request(path)
    assert.equal(res.status, 423)
    assert.equal((await res.json()).code, 'STAGE4_OPERATIONS_DISABLED')
    assert.equal(fixture.transactions, transactionsBefore)
  })
}

test('retry release dengan key sama tetap terkunci', async () => {
  const transactionsBefore = fixture.transactions
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await request('/release')
    assert.equal(res.status, 423)
    assert.equal((await res.json()).code, 'STAGE4_OPERATIONS_DISABLED')
  }
  assert.equal(fixture.transactions, transactionsBefore)
})

test('preview kosong tersedia tetapi tidak pernah operational-ready', async () => {
  const res = await request('/calculate')
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.persistResult, null)
  assert.equal(body.operationalReady, false)
  assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-02_PENDING')))
  assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-06_PENDING')))
  assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-08_PENDING')))
  assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('CYCLE_TIMES_PROVISIONAL')))
  assert.ok(body.readinessBlockers.some((blocker: string) => blocker.startsWith('CALENDAR_SOURCE')))
})

test('preview lengkap tetap belum operational-ready saat keputusan bisnis pending', async () => {
  populatedPreview = true
  try {
    const res = await request('/calculate')
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.operationalReady, false)
    assert.equal(body.dailyAllocations[0].lines[0].plannedQtyPcs, 20)
    assert.equal(body.dailyAllocations[0].masterDataIssues.length, 0)
    assert.deepEqual(body.readinessBlockers.map((blocker: string) => blocker.split(':')[0]), ['STAGE4_OPERATIONS_DISABLED'])
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-02_PENDING')))
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('CALENDAR_SOURCE')))
  } finally {
    populatedPreview = false
  }
})

test('configured calendar does not clear readiness blockers from invalid shift config', async () => {
  populatedPreview = true
  shiftConfigValid = false
  try {
    const res = await request('/calculate')
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.operationalReady, false)
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('CALENDAR_SOURCE')))
    assert.ok(body.readinessBlockers.some((blocker: string) => blocker.startsWith('SHIFT_CONFIG_MISMATCH')))
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-06_PENDING')))
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-08_PENDING')))
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('CYCLE_TIMES_PROVISIONAL')))
    assert.ok(!body.readinessBlockers.some((blocker: string) => blocker.startsWith('A-02_PENDING')))
  } finally {
    populatedPreview = false
    shiftConfigValid = true
  }
})

test('provisional blocker is removed; unrelated blockers and Stage 4 activation gate remain', async () => {
  const { stage4ReadinessBlockers, requireStage4Operations } = await import('../../src/middleware/stage4Operations.js')
  const blockers = stage4ReadinessBlockers([])
  assert.deepEqual(blockers, [])
  assert.ok(!blockers.some((b) => b.startsWith('A-02_PENDING')))
  assert.ok(!blockers.some((b) => b.startsWith('A-06_PENDING')))
  assert.ok(!blockers.some((b) => b.startsWith('A-08_PENDING')))

  const blockersWithConfig = stage4ReadinessBlockers(['CALENDAR_SOURCE: default', 'SHIFT_CONFIG_INCOMPLETE: S1'])
  assert.ok(blockersWithConfig.some((b) => b.startsWith('CALENDAR_SOURCE')))
  assert.ok(blockersWithConfig.some((b) => b.startsWith('SHIFT_CONFIG_INCOMPLETE')))
  assert.ok(!blockersWithConfig.some((b) => b.startsWith('CYCLE_TIMES_PROVISIONAL')))
  assert.ok(!blockersWithConfig.some((b) => b.startsWith('A-02_PENDING')))
  assert.ok(!blockersWithConfig.some((b) => b.startsWith('A-06_PENDING')))
  assert.ok(!blockersWithConfig.some((b) => b.startsWith('A-08_PENDING')))

  const prev = process.env.STAGE4_OPERATIONS_ENABLED
  delete process.env.STAGE4_OPERATIONS_ENABLED
  try {
    let status = 0
    let body: any
    const req: any = { query: {} }
    const res: any = { status(code: number) { status = code; return this }, json(payload: any) { body = payload; return this } }
    let nextCalled = false
    requireStage4Operations(req, res, () => { nextCalled = true })
    assert.equal(nextCalled, false)
    assert.equal(status, 423)
    assert.equal(body.code, 'STAGE4_OPERATIONS_DISABLED')
    assert.equal(body.blockers, undefined)
  } finally {
    if (prev === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
    else process.env.STAGE4_OPERATIONS_ENABLED = prev
  }
})

test('non-Admin tetap mendapat 403 sebelum gate', async () => {
  const res = await request('/release', 'leader')
  assert.equal(res.status, 403)
})

test('operatorCount nol tidak menghasilkan kapasitas fallback', () => {
  const result = evaluateShiftConfig([
    { name: 'Shift 1', workHours: 8, maxOvertimeMinutes: 9, operatorCount: 0 },
    { name: 'Shift 2', workHours: 7, maxOvertimeMinutes: 150, operatorCount: 0 },
  ])
  assert.deepEqual(result.activeShift, { s1Active: false, s2Active: false })
  assert.deepEqual(result.shiftCapacity, {
    s1: { normal: 0, overtime: 0, max: 0 },
    s2: { normal: 0, overtime: 0, max: 0 },
  })
  assert.equal(result.warnings.filter((warning) => warning.startsWith('SHIFT_CONFIG_INCOMPLETE')).length, 2)
  assert.ok(result.warnings.some((warning) => warning.startsWith('SHIFT_CONFIG_MISMATCH')))
})

test('kapasitas mengikuti jumlah operator dan overtime aktual 9 menit', () => {
  const { shiftCapacity, warnings } = evaluateShiftConfig([
    { name: 'Shift 1', workHours: 8, maxOvertimeMinutes: 9, operatorCount: 2 },
    { name: 'Shift 2', workHours: 7, maxOvertimeMinutes: 150, operatorCount: 3 },
  ])
  assert.deepEqual(shiftCapacity, {
    s1: { normal: 960, overtime: 18, max: 978 },
    s2: { normal: 1260, overtime: 450, max: 1710 },
  })
  assert.ok(warnings.some((warning) => warning.startsWith('SHIFT_CONFIG_MISMATCH')))
  assert.ok(!warnings.some((warning) => warning.startsWith('SHIFT_CONFIG_INCOMPLETE')))
})
