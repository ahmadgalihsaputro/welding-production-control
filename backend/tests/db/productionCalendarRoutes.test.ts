// PostgreSQL integration test for the real settings routes.
import '../helpers/testDbGuard.js'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { Prisma, PrismaClient } from '@prisma/client'
import { startTestServer, type TestServer } from '../helpers/testServer.js'
import { TEST_JWT_SECRET } from '../helpers/testDbGuard.js'

const prisma = new PrismaClient()
const calendarKey = 'production-calendar'
const scope = `CALENDAR-HTTP-${randomUUID().replaceAll('-', '').toUpperCase()}-`

let server: TestServer
let adminId = ''
let operatorId = ''
let adminToken = ''
let operatorToken = ''
let originalCalendar: { value: Prisma.JsonValue; updatedAt: Date } | null = null
let calendarSnapshotTaken = false

async function request(method: string, body?: unknown, token = adminToken) {
  const response = await fetch(`${server.baseUrl}/api/settings/production-calendar`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, data: await response.json() }
}

describe('Production calendar settings — PostgreSQL HTTP integration', () => {
  before(async () => {
    server = await startTestServer()
    originalCalendar = await prisma.appSetting.findUnique({
      where: { key: calendarKey },
      select: { value: true, updatedAt: true },
    })
    calendarSnapshotTaken = true
    await prisma.appSetting.deleteMany({ where: { key: calendarKey } })

    const admin = await prisma.user.create({
      data: {
        employeeId: `${scope}ADM`,
        username: `${scope}admin`,
        name: 'Calendar Test Admin',
        password: 'test-only',
        role: 'admin',
        roleLabel: 'Administrator',
        area: 'Welding',
        line: 'Robot G',
        initials: 'CTA',
      },
    })
    adminId = admin.id

    const operator = await prisma.user.create({
      data: {
        employeeId: `${scope}OPR`,
        username: `${scope}operator`,
        name: 'Calendar Test Operator',
        password: 'test-only',
        role: 'operator_assy',
        roleLabel: 'Operator Assy',
        area: 'Welding',
        line: 'Robot G',
        initials: 'CTO',
      },
    })
    operatorId = operator.id
    adminToken = jwt.sign({ sub: admin.id }, TEST_JWT_SECRET, { expiresIn: '1h' })
    operatorToken = jwt.sign({ sub: operator.id }, TEST_JWT_SECRET, { expiresIn: '1h' })
  })

  after(async () => {
    try {
      const userIds = [adminId, operatorId].filter(Boolean)
      if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    } finally {
      try {
        if (calendarSnapshotTaken) {
          if (originalCalendar) {
            const value = originalCalendar.value === null
              ? Prisma.JsonNull
              : originalCalendar.value as Prisma.InputJsonValue
            await prisma.appSetting.upsert({
              where: { key: calendarKey },
              update: { value, updatedAt: originalCalendar.updatedAt },
              create: { key: calendarKey, value, updatedAt: originalCalendar.updatedAt },
            })
          } else {
            await prisma.appSetting.deleteMany({ where: { key: calendarKey } })
          }
        }
      } finally {
        try {
          await server?.close()
        } finally {
          await prisma.$disconnect()
        }
      }
    }
  })

  test('Admin PUT persists calendar for GET; non-Admin is denied; missing setting stays preview-only', async () => {
    const missingResponse = await request('GET')
    assert.equal(missingResponse.status, 200)
    assert.deepEqual(missingResponse.data, {
      workdays: [1, 2, 3, 4, 5],
      holidays: [],
      collectiveLeave: [],
      workingOverrides: [],
      source: 'default',
    })
    assert.equal(await prisma.appSetting.findUnique({ where: { key: calendarKey } }), null)

    const calendar = {
      workdays: [1, 2, 3, 4, 5],
      holidays: ['2027-01-01'],
      collectiveLeave: ['2027-01-04'],
      workingOverrides: ['2027-01-02'],
    }
    const deniedResponse = await request('PUT', { value: calendar }, operatorToken)
    assert.equal(deniedResponse.status, 403)
    assert.equal(await prisma.appSetting.findUnique({ where: { key: calendarKey } }), null)

    const savedResponse = await request('PUT', { value: calendar })
    assert.equal(savedResponse.status, 200)
    assert.equal(savedResponse.data.source, 'configured')
    assert.deepEqual(savedResponse.data.workdays, calendar.workdays)
    assert.deepEqual(savedResponse.data.holidays, calendar.holidays)
    assert.deepEqual(savedResponse.data.collectiveLeave, calendar.collectiveLeave)
    assert.deepEqual(savedResponse.data.workingOverrides, calendar.workingOverrides)

    const stored = await prisma.appSetting.findUnique({ where: { key: calendarKey } })
    assert.ok(stored, 'Admin PUT must create the AppSetting row in PostgreSQL')
    assert.deepEqual(stored.value, {
      ...calendar,
      configuredAt: savedResponse.data.configuredAt,
    })

    const loadedResponse = await request('GET')
    assert.equal(loadedResponse.status, 200)
    assert.equal(loadedResponse.data.source, 'configured')
    assert.deepEqual(loadedResponse.data.workdays, calendar.workdays)
    assert.deepEqual(loadedResponse.data.holidays, calendar.holidays)
    assert.deepEqual(loadedResponse.data.collectiveLeave, calendar.collectiveLeave)
    assert.deepEqual(loadedResponse.data.workingOverrides, calendar.workingOverrides)
    assert.equal(loadedResponse.data.configuredAt, savedResponse.data.configuredAt)
  })
})
