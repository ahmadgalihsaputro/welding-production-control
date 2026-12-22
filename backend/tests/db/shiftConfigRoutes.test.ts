import '../helpers/testDbGuard.js'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { PrismaClient } from '@prisma/client'
import { startTestServer, type TestServer } from '../helpers/testServer.js'
import { planningFixtures } from '../helpers/planningFixtures.js'
import { TEST_JWT_SECRET } from '../helpers/testDbGuard.js'
import { evaluateShiftConfig } from '../../src/modules/weekly-plan/productionPlanning.service.js'

const prisma = new PrismaClient()
const config = planningFixtures(prisma)
const scope = `SHIFT-HTTP-${cryptoRandom()}-`

function cryptoRandom() {
  return Math.random().toString(36).slice(2, 10).toUpperCase()
}

let server: TestServer
let adminId = ''
let operatorId = ''
let adminToken = ''
let operatorToken = ''
let shiftSnapshots: Array<{
  id: string
  name: string
  start: string
  end: string
  breakStart: string
  breakEnd: string
  workHours: number
  maxOvertimeMinutes: number
  operatorCount: number
  active: boolean
}> = []
let snapshotTaken = false

async function request(method: string, path: string, body?: unknown, token = adminToken) {
  const response = await fetch(`${server.baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, data: text ? JSON.parse(text) : null }
}

describe('ShiftConfig admin routes — PostgreSQL HTTP integration', () => {
  before(async () => {
    server = await startTestServer()
    await config.shifts()
    const shifts = await prisma.shiftConfig.findMany({ orderBy: { start: 'asc' } })
    shiftSnapshots = shifts.map((s) => ({
      id: s.id, name: s.name, start: s.start, end: s.end,
      breakStart: s.breakStart, breakEnd: s.breakEnd, workHours: s.workHours,
      maxOvertimeMinutes: s.maxOvertimeMinutes, operatorCount: s.operatorCount, active: s.active,
    }))
    snapshotTaken = true
    assert.ok(shiftSnapshots.some((s) => s.name === 'Shift 1'), 'Shift 1 fixture required')
    assert.ok(shiftSnapshots.some((s) => s.name === 'Shift 2'), 'Shift 2 fixture required')

    const admin = await prisma.user.create({
      data: {
        employeeId: `${scope}ADM`, username: `${scope}admin`, name: 'Shift Test Admin',
        password: 'test-only', role: 'admin', roleLabel: 'Administrator',
        area: 'Welding', line: 'Robot G', initials: 'STA',
      },
    })
    adminId = admin.id
    const operator = await prisma.user.create({
      data: {
        employeeId: `${scope}OPR`, username: `${scope}operator`, name: 'Shift Test Operator',
        password: 'test-only', role: 'operator_assy', roleLabel: 'Operator Assy',
        area: 'Welding', line: 'Robot G', initials: 'STO',
      },
    })
    operatorId = operator.id
    adminToken = jwt.sign({ sub: admin.id }, TEST_JWT_SECRET, { expiresIn: '1h' })
    operatorToken = jwt.sign({ sub: operator.id }, TEST_JWT_SECRET, { expiresIn: '1h' })
  })

  after(async () => {
    try {
      const ids = [adminId, operatorId].filter(Boolean)
      if (ids.length) await prisma.user.deleteMany({ where: { id: { in: ids } } })
    } finally {
      try {
        if (snapshotTaken) {
          for (const s of shiftSnapshots) {
            await prisma.shiftConfig.update({
              where: { id: s.id },
              data: {
                name: s.name, start: s.start, end: s.end, breakStart: s.breakStart, breakEnd: s.breakEnd,
                workHours: s.workHours, maxOvertimeMinutes: s.maxOvertimeMinutes,
                operatorCount: s.operatorCount, active: s.active,
              },
            })
          }
        }
      } finally {
        try { await config.restore() } finally {
          try { await server?.close() } finally { await prisma.$disconnect() }
        }
      }
    }
  })

  test('GET shows stored ShiftConfig; Admin can update/read back; non-Admin denied; readiness follows config', async () => {
    const getBefore = await request('GET', '/api/master/shifts')
    assert.equal(getBefore.status, 200)
    const beforeRows = getBefore.data as Array<any>
    const s1 = beforeRows.find((r) => r.name === 'Shift 1')
    const s2 = beforeRows.find((r) => r.name === 'Shift 2')
    assert.ok(s1 && s2)
    assert.equal(typeof s1.operatorCount, 'number')
    assert.equal(typeof s1.workHours, 'number')

    // Non-admin denied (PATCH)
    const denied = await request('PATCH', `/api/master/shifts/${s1.id}`, { operatorCount: 9 }, operatorToken)
    assert.equal(denied.status, 403)

    // Admin updates operatorCount
    const updOp = await request('PATCH', `/api/master/shifts/${s1.id}`, { operatorCount: 7 })
    assert.equal(updOp.status, 200)
    assert.equal(updOp.data.operatorCount, 7)

    // Admin updates workHours + overtime per Q-02
    const updS1 = await request('PATCH', `/api/master/shifts/${s1.id}`, { workHours: 8, maxOvertimeMinutes: 200, operatorCount: 7 })
    assert.equal(updS1.status, 200)
    const updS2 = await request('PATCH', `/api/master/shifts/${s2.id}`, { workHours: 7, maxOvertimeMinutes: 150, operatorCount: 6 })
    assert.equal(updS2.status, 200)

    // Readback same values
    const getAfter = await request('GET', '/api/master/shifts')
    assert.equal(getAfter.status, 200)
    const afterRows = getAfter.data as Array<any>
    const s1After = afterRows.find((r) => r.name === 'Shift 1')
    const s2After = afterRows.find((r) => r.name === 'Shift 2')
    assert.equal(s1After.operatorCount, 7)
    assert.equal(s1After.workHours, 8)
    assert.equal(s1After.maxOvertimeMinutes, 200)
    assert.equal(s2After.operatorCount, 6)
    assert.equal(s2After.workHours, 7)
    assert.equal(s2After.maxOvertimeMinutes, 150)

    // Readiness impact: valid shift config removes shift-config blockers
    const stored = await prisma.shiftConfig.findMany({ orderBy: { start: 'asc' } })
    const validEval = evaluateShiftConfig(stored)
    assert.deepEqual(validEval.warnings.filter((w) => w.startsWith('SHIFT_CONFIG_') || w.startsWith('NO_ACTIVE_SHIFT')), [])
    assert.equal(validEval.activeShift.s1Active, true)
    assert.equal(validEval.activeShift.s2Active, true)

    // Operator count zero/invalid => readiness blocker (API accepts 0; evaluate flags it)
    const zeroUpd = await request('PATCH', `/api/master/shifts/${s1.id}`, { operatorCount: 0 })
    assert.equal(zeroUpd.status, 200)
    assert.equal(zeroUpd.data.operatorCount, 0)
    const storedZero = await prisma.shiftConfig.findMany({ orderBy: { start: 'asc' } })
    const zeroEval = evaluateShiftConfig(storedZero)
    assert.ok(zeroEval.warnings.some((w) => w.includes('SHIFT_CONFIG_INCOMPLETE') && w.includes('Shift 1')))

    // Negative/invalid rejected by API
    const bad = await request('PATCH', `/api/master/shifts/${s1.id}`, { operatorCount: -1 })
    assert.ok(bad.status === 400 || bad.status === 422)

    // Restore valid but keep other config incomplete scenario: shift config valid alone does NOT make readiness fully ready
    await request('PATCH', `/api/master/shifts/${s1.id}`, { workHours: 8, maxOvertimeMinutes: 200, operatorCount: 3 })
    const storedValid = await prisma.shiftConfig.findMany({ orderBy: { start: 'asc' } })
    const validEval2 = evaluateShiftConfig(storedValid)
    assert.deepEqual(validEval2.warnings.filter((w) => w.startsWith('SHIFT_CONFIG_') || w.startsWith('NO_ACTIVE_SHIFT')), [])
    // Still blocked overall by provisional/calendar/env gates in real system (not removed here)
    const { stage4ReadinessBlockers } = await import('../../src/middleware/stage4Operations.js')
    const overall = stage4ReadinessBlockers(['CALENDAR_SOURCE: using a preview-only fallback calendar. Configure production-calendar AppSetting.'])
    assert.ok(!overall.some((blocker) => blocker.startsWith('CYCLE_TIMES_PROVISIONAL')))
    assert.ok(overall.includes('CALENDAR_SOURCE: using a preview-only fallback calendar. Configure production-calendar AppSetting.'))
    assert.ok(!overall.some((b) => b.startsWith('SHIFT_CONFIG_')))
  })
})
