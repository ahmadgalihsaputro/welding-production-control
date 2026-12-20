import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import { after, before, test } from 'node:test'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { startTestServer, type TestServer } from '../helpers/testServer.js'
import { TEST_JWT_SECRET } from '../helpers/testDbGuard.js'
import { cleanupWeeklyPlans, createFixtureScope } from '../helpers/fixtureScope.js'
import { planningFixtures } from '../helpers/planningFixtures.js'
import {
  resetUatPrinterStub,
  getUatPrinterStubCallCount,
  setUatPrinterStubOutcome,
} from '../../src/uat/printerStub.js'

const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()
const scope = createFixtureScope('WPP-SPOOL')
const partNumber = `${scope.prefix}PN25`
const failedPartNumber = `${scope.prefix}PN25-FAIL`
const unknownPartNumber = `${scope.prefix}PN25-UNKNOWN`
const partNumbers = [partNumber, failedPartNumber, unknownPartNumber]
const locationCode = `${scope.prefix}STORE`
const printerId = `${scope.prefix}PRINTER`
const shift2ProbeId = `${scope.prefix}SHIFT2-PROBE`
const date = '2026-12-21'
const config = planningFixtures(prisma)
const planNumbers = new Set<string>()

const printerHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === '../lib/printSpool.js' &&
      context.parentURL?.endsWith('/routes/printing.ts')
    ) {
      return nextResolve('../uat/printerStub.js', context)
    }
    return nextResolve(specifier, context)
  },
})

let server: TestServer
let adminToken = ''
let leaderToken = ''
let operatorToken = ''
let shift2OperatorToken = ''
let noSkillOperatorToken = ''
let workAreaId = ''
let createdWorkArea = false
let previousGate: string | undefined
let scheduledItems: Record<string, { id: string; [key: string]: any }>

interface ApiResult {
  status: number
  data: any
}

async function request(
  path: string,
  method = 'GET',
  body?: unknown,
  token = adminToken,
): Promise<ApiResult> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`${server.baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, data: await response.json().catch(() => ({})) }
}

function token(userId: string, role: string): string {
  return jwt.sign({ sub: userId, role }, TEST_JWT_SECRET, { expiresIn: '7d' })
}

async function createUser(input: {
  suffix: string
  role: 'admin' | 'leader' | 'operator_assy'
  shiftBase?: 1 | 2
}) {
  const password = await bcrypt.hash('test-only-password', 4)
  return prisma.user.create({
    data: {
      id: scope.ownedKey(`${scope.prefix}${input.suffix}`),
      employeeId: scope.ownedKey(`${scope.prefix}E-${input.suffix}`),
      username: scope.ownedKey(`${scope.prefix}U-${input.suffix}`),
      name: `${input.suffix} User`,
      password,
      role: input.role,
      roleLabel: input.role,
      area: 'Welding',
      line: 'Robot G',
      status: 'active',
      initials: input.suffix.slice(0, 2),
      shiftMode: input.role === 'operator_assy' ? 'rotating' : 'non_shift',
      shiftBase: input.shiftBase ?? 1,
      shiftAnchorDate: input.role === 'operator_assy' ? new Date(`${date}T00:00:00.000Z`) : null,
    },
  })
}

async function createScheduledPlan() {
  const created = await request('/api/weekly-plan', 'POST', {
    periodStart: date,
    periodEnd: date,
    lines: partNumbers.map((scheduledPart) => ({
      partNumber: scheduledPart,
      days: [{ collectDate: date, customerCollectQty: 25 }],
    })),
  })
  assert.equal(created.status, 201, JSON.stringify(created.data))
  scope.recordPlan(created.data.id)
  planNumbers.add(created.data.planNumber)

  const preview = await request(`/api/weekly-plan/${created.data.id}/calculate`, 'POST')
  assert.equal(preview.status, 200, JSON.stringify(preview.data))

  const scheduled = await request(`/api/weekly-plan/${created.data.id}/schedule`, 'POST', {
    expectedRevision: preview.data.plan.revision,
    previewFingerprint: preview.data.previewFingerprint,
    releaseReason: 'Isolated print UAT',
    releaseKey: `${scope.prefix}RELEASE`,
  })
  assert.equal(scheduled.status, 200, JSON.stringify(scheduled.data))
  assert.equal(scheduled.data.createdQueueItems, partNumbers.length)
  const queueItems = await prisma.queueItem.findMany({
    where: { partNumber: { in: partNumbers } },
    orderBy: { no: 'asc' },
  })
  assert.equal(queueItems.length, partNumbers.length)
  return Object.fromEntries(queueItems.map((item) => [item.partNumber, item]))
}

before(async () => {
  server = await startTestServer({ simulateStage4BusinessApproval: true })
  previousGate = process.env.STAGE4_OPERATIONS_ENABLED
  process.env.STAGE4_OPERATIONS_ENABLED = 'true'
  await config.shifts()
  await config.calendar({ workdays: [1, 2, 3, 4, 5], holidays: [] })

  const existingArea = await prisma.workArea.findUnique({
    where: { line_type_process: { line: 'Robot G', type: 'Assy', process: 'Welding' } },
    select: { id: true },
  })
  if (existingArea) {
    workAreaId = existingArea.id
  } else {
    const area = await prisma.workArea.create({
      data: { label: `${scope.prefix}Robot G`, line: 'Robot G', type: 'Assy', process: 'Welding' },
      select: { id: true },
    })
    workAreaId = area.id
    createdWorkArea = true
  }

  await prisma.inventoryLocation.create({
    data: { code: locationCode, name: locationCode, type: 'Store', line: 'Robot G', status: 'active' },
  })
  for (const fixturePartNumber of partNumbers) {
    await prisma.stockItem.create({
      data: {
        partNumber: fixturePartNumber,
        description: 'Isolated print UAT part',
        category: 'Assy',
        store: 0,
        packaging: 25,
        location: locationCode,
      },
    })
    await prisma.productionPart.create({
      data: {
        partNumber: fixturePartNumber,
        line: 'Robot G',
        type: 'Assy',
        process: 'Welding',
        models: ['MODEL-A'],
        packaging: 25,
        cycleTime: 60,
        status: 'active',
      },
    })
  }
  await prisma.device.create({
    data: {
      id: printerId,
      name: 'WPC UAT Printer',
      type: 'Printer',
      location: 'UAT',
      status: 'online',
      windowsPrinterName: 'WPC UAT Printer',
    },
  })

  const admin = await createUser({ suffix: 'ADMIN', role: 'admin' })
  const leader = await createUser({ suffix: 'LEADER', role: 'leader' })
  const operator = await createUser({ suffix: 'OPERATOR', role: 'operator_assy', shiftBase: 1 })
  const shift2Operator = await createUser({ suffix: 'OPERATOR-S2', role: 'operator_assy', shiftBase: 2 })
  const noSkillOperator = await createUser({ suffix: 'OPERATOR-NO-SKILL', role: 'operator_assy', shiftBase: 1 })
  adminToken = token(admin.id, 'admin')
  leaderToken = token(leader.id, 'leader')
  operatorToken = token(operator.id, 'operator_assy')
  shift2OperatorToken = token(shift2Operator.id, 'operator_assy')
  noSkillOperatorToken = token(noSkillOperator.id, 'operator_assy')
  await prisma.userWorkArea.create({ data: { userId: operator.id, workAreaId } })
  await prisma.userWorkArea.create({ data: { userId: shift2Operator.id, workAreaId } })
  await prisma.userWorkArea.create({ data: { userId: noSkillOperator.id, workAreaId } })
  for (const fixturePartNumber of partNumbers) {
    await prisma.userPartSkill.create({ data: { userId: operator.id, partNumber: fixturePartNumber } })
    await prisma.userPartSkill.create({ data: { userId: shift2Operator.id, partNumber: fixturePartNumber } })
  }
  scheduledItems = await createScheduledPlan()
  resetUatPrinterStub()
})

after(async () => {
  try {
    await prisma.queuePrintJob.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.kanbanScanEvent.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.queueItem.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.queueItem.deleteMany({ where: { id: shift2ProbeId } })
    await prisma.ledgerEntry.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { title: { contains: scope.prefix } },
          { detail: { contains: scope.prefix } },
          { line: { in: [...planNumbers] } },
        ],
      },
    })
    await cleanupWeeklyPlans(prisma, scope)
    await prisma.user.deleteMany({ where: { id: { startsWith: scope.prefix } } })
    await prisma.device.deleteMany({ where: { id: printerId } })
    await prisma.productionPart.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.stockItem.deleteMany({ where: { partNumber: { in: partNumbers } } })
    await prisma.inventoryLocation.deleteMany({ where: { code: locationCode } })
    if (createdWorkArea) await prisma.workArea.deleteMany({ where: { id: workAreaId } })
    await config.restore()
  } finally {
    if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
    else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
    resetUatPrinterStub()
    printerHook.deregister()
    await prisma.$disconnect()
    await server?.close()
  }
})

test('scheduled Robot G print and stock-only collect replay reconcile once', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T12:00:00.000Z') })
  const item = scheduledItems[partNumber]
  const beforeReleaseStock = await prisma.stockItem.findUniqueOrThrow({
    where: { partNumber },
    select: { store: true },
  })
  assert.equal(beforeReleaseStock.store, 0)
  assert.equal(await prisma.ledgerEntry.count({ where: { partNumber } }), 0)

  const adminQueue = await request('/api/production/queue', 'GET', undefined, adminToken)
  const leaderQueue = await request('/api/production/queue', 'GET', undefined, leaderToken)
  const noSkillQueue = await request('/api/production/queue', 'GET', undefined, noSkillOperatorToken)
  assert.equal(adminQueue.status, 200)
  assert.equal(leaderQueue.status, 200)
  assert.equal(noSkillQueue.status, 200)
  assert.equal(adminQueue.data.find((entry: { id: string }) => entry.id === item.id)?.scheduleState, 'scheduled')
  assert.equal(leaderQueue.data.find((entry: { id: string }) => entry.id === item.id)?.scheduleState, 'scheduled')
  assert.equal(noSkillQueue.data.some((entry: { id: string }) => entry.id === item.id), false)

  const deniedLabel = await request(`/api/production/queue/${item.id}/label`, 'GET', undefined, adminToken)
  const deniedSpool = await request('/api/printing/spool', 'POST', {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: item.id,
    requestId: randomUUID(),
    queueItemQuantity: item.taken,
  }, adminToken)
  const deniedStatus = await request(`/api/production/queue/${item.id}`, 'PATCH', {
    status: 'running',
  }, adminToken)
  assert.equal(deniedLabel.status, 403)
  assert.equal(deniedSpool.status, 403)
  assert.equal(deniedStatus.status, 403)
  assert.equal(getUatPrinterStubCallCount(), 0)
  assert.equal(await prisma.queuePrintJob.count({ where: { queueItemId: item.id } }), 0)

  context.mock.timers.setTime(Date.parse('2026-12-21T00:29:59.000Z'))
  const shiftOneEarly = await request(`/api/production/queue/${item.id}/label`, 'GET', undefined, operatorToken)
  const earlyRequestId = randomUUID()
  const shiftOneEarlySpool = await request('/api/printing/spool', 'POST', {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: item.id,
    requestId: earlyRequestId,
    queueItemQuantity: item.taken,
  }, operatorToken)
  const shiftOneEarlyStatus = await request(`/api/production/queue/${item.id}`, 'PATCH', {
    status: 'running',
  }, operatorToken)
  assert.equal(shiftOneEarly.status, 403)
  assert.equal(shiftOneEarlySpool.status, 403)
  assert.equal(shiftOneEarlyStatus.status, 403)
  assert.equal(await prisma.queuePrintJob.count({ where: { idempotencyKey: earlyRequestId } }), 0)
  assert.equal((await prisma.queueItem.findUniqueOrThrow({ where: { id: item.id } })).status, 'waiting')

  context.mock.timers.setTime(Date.parse('2026-12-21T00:30:00.000Z'))
  const noSkillLabel = await request(`/api/production/queue/${item.id}/label`, 'GET', undefined, noSkillOperatorToken)
  const noSkillSpool = await request('/api/printing/spool', 'POST', {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: item.id,
    requestId: randomUUID(),
    queueItemQuantity: item.taken,
  }, noSkillOperatorToken)
  const label = await request(`/api/production/queue/${item.id}/label`, 'GET', undefined, operatorToken)
  assert.equal(noSkillLabel.status, 403)
  assert.equal(noSkillSpool.status, 403)
  assert.equal(label.status, 200, JSON.stringify(label.data))
  assert.equal(label.data.label.payload, partNumber)
  const requestId = randomUUID()
  const spoolBody = {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: item.id,
    requestId,
    queueItemQuantity: item.taken,
  }
  const printed = await request('/api/printing/spool', 'POST', spoolBody, operatorToken)
  assert.equal(printed.status, 200, JSON.stringify(printed.data))
  const replay = await request('/api/printing/spool', 'POST', spoolBody, operatorToken)
  assert.equal(replay.status, 200, JSON.stringify(replay.data))
  assert.equal(replay.data.duplicate, true)
  assert.equal(getUatPrinterStubCallCount(), 1)

  const printJob = await prisma.queuePrintJob.findUniqueOrThrow({ where: { id: printed.data.job.id } })
  const storeIn = await prisma.ledgerEntry.findMany({
    where: { partNumber, type: 'Store In' },
  })
  assert.equal(printJob.spoolStatus, 'spooled')
  assert.equal(storeIn.length, 1)
  assert.equal(storeIn[0].qty, item.taken)
  assert.equal(storeIn[0].reference, `PRINT:${printJob.id}`)

  const scanKey = randomUUID()
  const scan = await request('/api/scan', 'POST', {
    code: partNumber,
    source: 'hid',
    idempotencyKey: scanKey,
  }, operatorToken)
  const scanReplay = await request('/api/scan', 'POST', {
    code: partNumber,
    source: 'hid',
    idempotencyKey: scanKey,
  }, operatorToken)
  assert.equal(scan.status, 201, JSON.stringify(scan.data))
  assert.equal(scanReplay.status, 201, JSON.stringify(scanReplay.data))
  assert.equal(scanReplay.data.request.id, scan.data.request.id)
  assert.equal(scan.data.request.queueItemId, undefined)

  const event = await prisma.kanbanScanEvent.findUniqueOrThrow({ where: { id: scan.data.request.id } })
  const pickup = await prisma.ledgerEntry.findFirstOrThrow({
    where: { type: 'Collect Pickup', reference: `SCAN:${event.kanbanId}` },
  })
  const stock = await prisma.stockItem.findUniqueOrThrow({ where: { partNumber } })
  const queueAfterScan = await prisma.queueItem.findMany({ where: { partNumber } })
  assert.equal(event.qtyPcs, item.taken)
  assert.equal(event.queueItemId, null)
  assert.equal(pickup.qty, -item.taken)
  assert.notEqual(storeIn[0].reference, pickup.reference)
  assert.equal(stock.store, 0)
  assert.equal(queueAfterScan.length, 1)
  assert.equal(await prisma.kanbanScanEvent.count({ where: { partNumber } }), 1)
  assert.equal(await prisma.ledgerEntry.count({ where: { partNumber } }), 2)
})

test('failed spool holds stock until Admin marks no physical print', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T00:30:00.000Z') })
  const item = scheduledItems[failedPartNumber]
  const requestId = randomUUID()
  const body = {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: item.id,
    requestId,
    queueItemQuantity: item.taken,
  }
  resetUatPrinterStub()
  setUatPrinterStubOutcome('failed')

  const failed = await request('/api/printing/spool', 'POST', body, operatorToken)
  assert.equal(failed.status, 502, JSON.stringify(failed.data))
  assert.equal(getUatPrinterStubCallCount(), 1)
  const held = await prisma.queueItem.findUniqueOrThrow({ where: { id: item.id } })
  const failedJob = await prisma.queuePrintJob.findUniqueOrThrow({ where: { idempotencyKey: requestId } })
  assert.equal(held.printStatus, 'unknown')
  assert.equal(failedJob.spoolStatus, 'unknown')
  assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: failedPartNumber } }), 0)

  const replay = await request('/api/printing/spool', 'POST', body, operatorToken)
  assert.equal(replay.status, 409)
  assert.equal(getUatPrinterStubCallCount(), 1)

  const recovered = await request('/api/printing/print/recover', 'POST', {
    queueItemId: item.id,
    action: 'mark-failed',
    reason: 'Printer produced no label',
  }, adminToken)
  assert.equal(recovered.status, 200, JSON.stringify(recovered.data))
  assert.equal(recovered.data.item.printStatus, 'pending')
  assert.equal((await prisma.queuePrintJob.findUniqueOrThrow({ where: { idempotencyKey: requestId } })).spoolStatus, 'failed')
  assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: failedPartNumber } }), 0)
})

test('uncertain spool confirmation runs once under concurrent recovery', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T00:30:00.000Z') })
  const item = scheduledItems[unknownPartNumber]
  const requestId = randomUUID()
  resetUatPrinterStub()
  setUatPrinterStubOutcome('unknown')
  const printed = await request('/api/printing/spool', 'POST', {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: item.id,
    requestId,
    queueItemQuantity: item.taken,
  }, operatorToken)
  assert.equal(printed.status, 502, JSON.stringify(printed.data))
  assert.equal(getUatPrinterStubCallCount(), 1)
  assert.equal(await prisma.ledgerEntry.count({ where: { partNumber: unknownPartNumber } }), 0)

  const recoveryBody = {
    queueItemId: item.id,
    action: 'confirm-printed',
    reason: 'Operator verified label printed',
  }
  const recovered = await Promise.all([
    request('/api/printing/print/recover', 'POST', recoveryBody, adminToken),
    request('/api/printing/print/recover', 'POST', recoveryBody, adminToken),
  ])
  assert.deepEqual(recovered.map((result) => result.status).sort(), [200, 409])
  const printJob = await prisma.queuePrintJob.findUniqueOrThrow({ where: { idempotencyKey: requestId } })
  const stock = await prisma.stockItem.findUniqueOrThrow({ where: { partNumber: unknownPartNumber } })
  const storeIn = await prisma.ledgerEntry.findMany({
    where: { partNumber: unknownPartNumber, type: 'Store In' },
  })
  assert.equal(printJob.spoolStatus, 'spooled')
  assert.equal(stock.store, item.taken)
  assert.equal(storeIn.length, 1)
  assert.equal(storeIn[0].qty, item.taken)
  assert.equal(storeIn[0].reference, `PRINT-RECOVER:${item.id}:0`)
})

test('Shift 2 label gate opens at 20:30 and stays active after midnight', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:29:59.000Z') })
  const item = scheduledItems[partNumber]
  const highestNo = await prisma.queueItem.aggregate({ _max: { no: true } })
  await prisma.queueItem.create({
    data: {
      id: shift2ProbeId,
      no: (highestNo._max.no ?? 0) + 1,
      partNumber,
      model: item.model,
      type: 'Assy',
      line: 'Robot G',
      process: 'Welding',
      sourceShift: 1,
      targetShift: 2,
      printStatus: 'pending',
      kanban: '{}',
      taken: 25,
      productionDate: new Date(`${date}T00:00:00.000Z`),
      planStatus: 'planned',
      time: '20:30',
    },
  })

  const beforeShiftTwo = await request(
    `/api/production/queue/${shift2ProbeId}/label`,
    'GET',
    undefined,
    shift2OperatorToken,
  )
  assert.equal(beforeShiftTwo.status, 403)

  context.mock.timers.setTime(Date.parse('2026-12-21T13:30:00.000Z'))
  const shiftTwoStarts = await request(
    `/api/production/queue/${shift2ProbeId}/label`,
    'GET',
    undefined,
    shift2OperatorToken,
  )
  assert.equal(shiftTwoStarts.status, 200, JSON.stringify(shiftTwoStarts.data))

  context.mock.timers.setTime(Date.parse('2026-12-21T17:30:00.000Z'))
  const afterMidnight = await request(
    `/api/production/queue/${shift2ProbeId}/label`,
    'GET',
    undefined,
    shift2OperatorToken,
  )
  assert.equal(afterMidnight.status, 200, JSON.stringify(afterMidnight.data))
})
