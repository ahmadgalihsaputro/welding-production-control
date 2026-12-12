import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createScanAuth } from '../../src/middleware/scanAuth.js'

type FakeRes = {
  statusCode: number
  status: (code: number) => FakeRes
  json: (body?: unknown) => FakeRes
}

function createFakeRes(): FakeRes {
  const res = {
    statusCode: 0,
    status: (code: number) => {
      res.statusCode = code
      return res
    },
    json: () => res,
  }
  return res as FakeRes
}

const fakeNext = () => {}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

test('invalid JWT header does not fall back to pairing', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: (_req, res) => {
      res.status = (code: number) => { assert.equal(code, 401); return res }
      res.json = () => res
    },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = { headers: { authorization: 'Bearer bad' }, body: { pairingCode: 'SCN-D5885F64', code: '5220BA42' } }
  middleware(req, createFakeRes(), fakeNext)
  assert.equal(deviceLookups, 0)
})

test('invalid JWT with HID source does not fall back to pairing', async () => {
  let deviceLookups = 0
  let nextCalls = 0
  const middleware = createScanAuth({
    authenticateUser: (_req, res) => {
      res.status = (code: number) => { assert.equal(code, 401); return res }
      res.json = () => res
    },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = { headers: { authorization: 'Bearer bad' }, body: { code: '{"version":1}', source: 'hid' } }
  middleware(req, createFakeRes(), () => { nextCalls += 1 })
  assert.equal(deviceLookups, 0)
  assert.equal(nextCalls, 0)
})

test('device mode resolves an online Scanner', async () => {
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => ({
      id: 'device-1', name: 'Scanner HP', type: 'Scanner',
      pairingCode: 'SCN-D5885F64', status: 'online',
    }),
  })
  const req = { headers: {}, body: { pairingCode: 'SCN-D5885F64', code: '5220BA42' } }
  middleware(req, createFakeRes(), fakeNext)
  await flush()
  assert.equal(req.scanPrincipal?.kind, 'device')
  assert.equal(req.scanPrincipal?.scannerDeviceId, 'device-1')
  assert.equal(req.scanDeviceName, 'Scanner HP')
})

test('conflicting pairing is rejected before device lookup', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = {
    headers: {},
    body: { code: 'SCN-D5885F64|5220BA42', pairingCode: 'SCN-F5C46105' },
  }
  const fakeRes = createFakeRes()
  middleware(req, fakeRes, fakeNext)
  assert.equal(fakeRes.statusCode, 400)
  assert.equal(deviceLookups, 0)
})

test('JWT mode keeps user identity and resolves prefix device for lastSeen', async () => {
  const middleware = createScanAuth({
    authenticateUser: (req) => {
      req.user = { id: 'user-1', name: 'Operator', role: 'operator_assy' }
    },
    requireScanRole: () => {},
    findDeviceByPairingCode: async () => ({
      id: 'device-1', name: 'Scanner HP', type: 'Scanner',
      pairingCode: 'SCN-D5885F64', status: 'online',
    }),
  })
  const req = {
    headers: { authorization: 'Bearer valid' },
    body: { code: 'SCN-D5885F64|5220BA42' },
  }
  middleware(req, createFakeRes(), fakeNext)
  await flush()
  assert.equal(req.scanPrincipal?.kind, 'user')
  assert.equal(req.scanPrincipal?.scannerDeviceId, 'device-1')
  assert.equal(req.scanPrincipal?.source, 'hid')
  assert.equal(req.scanDeviceName, 'Scanner HP')
  assert.equal(req.scanPrincipal?.name, 'Operator')
})

test('auth device lookup failure forwards error to next', async () => {
  let nextArg: unknown
  let nextCalls = 0
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { throw new Error('db down') },
  })
  const req = { headers: {}, body: { pairingCode: 'SCN-D5885F64', code: '5220BA42' } }
  const fakeRes = createFakeRes()
  const next = (err?: unknown) => { nextCalls += 1; nextArg = err }
  middleware(req, fakeRes, next)
  await flush()
  assert.equal(nextCalls, 1)
  assert.equal((nextArg as Error).message, 'db down')
  assert.equal(fakeRes.statusCode, 0)
})

test('async authenticate next path resolves user principal once', async () => {
  let authNextCalls = 0
  let roleCalls = 0
  let handlerNextCalls = 0
  const middleware = createScanAuth({
    authenticateUser: (req, _res, next) => {
      setImmediate(() => {
        req.user = { id: 'user-2', name: 'Operator', role: 'operator_assy' }
        authNextCalls += 1
        next()
      })
    },
    requireScanRole: () => { roleCalls += 1 },
    findDeviceByPairingCode: async () => ({
      id: 'device-1', name: 'Scanner HP', type: 'Scanner',
      pairingCode: 'SCN-D5885F64', status: 'online',
    }),
  })
  const req = {
    headers: { authorization: 'Bearer valid' },
    body: { code: 'SCN-D5885F64|5220BA42' },
  }
  const next = () => { handlerNextCalls += 1 }
  middleware(req, createFakeRes(), next)
  await flush()
  assert.equal(authNextCalls, 1)
  assert.equal(roleCalls, 1)
  assert.equal(handlerNextCalls, 1)
  assert.equal(req.scanPrincipal?.kind, 'user')
  assert.equal(req.scanPrincipal?.scannerDeviceId, 'device-1')
  assert.equal(req.scanPrincipal?.source, 'hid')
})

test('authenticated HID scan without pairing uses user principal and no device lookup', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: (req) => {
      req.user = { id: 'user-1', name: 'Operator', role: 'operator_assy' }
    },
    requireScanRole: () => {},
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = {
    headers: { authorization: 'Bearer valid' },
    body: { code: '{"version":1,"kanbanId":"KANBAN-12345"}', source: 'hid' },
  }
  const nextCalls: number[] = []
  middleware(req, createFakeRes(), () => { nextCalls.push(1) })
  await flush()
  assert.equal(deviceLookups, 0)
  assert.equal(req.scanPrincipal?.kind, 'user')
  assert.equal(req.scanPrincipal?.source, 'hid')
  assert.equal(req.scanPrincipal?.scannerDeviceId, undefined)
  assert.equal(req.scanDeviceName, 'HID')
  assert.equal(req.scanPairingCode, undefined)
  assert.equal(nextCalls.length, 1)
})

test('HID source with a non-scan role is rejected before principal creation', async () => {
  let deviceLookups = 0
  let nextCalls = 0
  const middleware = createScanAuth({
    authenticateUser: (req) => {
      req.user = { id: 'user-9', name: 'Guest', role: 'management' }
    },
    requireScanRole: (_req, res) => {
      res.status(403).json({ message: 'forbidden' })
    },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = {
    headers: { authorization: 'Bearer valid' },
    body: { code: '{"version":1,"kanbanId":"KANBAN-12345"}', source: 'hid' },
  }
  const fakeRes = createFakeRes()
  middleware(req, fakeRes, () => { nextCalls += 1 })
  await flush()
  assert.equal(fakeRes.statusCode, 403)
  assert.equal(nextCalls, 0)
  assert.equal(req.scanPrincipal, undefined)
  assert.equal(deviceLookups, 0)
})

test('HID source without token still requires pairing', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const fakeRes = createFakeRes()
  const req = { headers: {}, body: { code: '{"version":1,"kanbanId":"KANBAN-12345"}', source: 'hid' } }
  middleware(req, fakeRes, fakeNext)
  await flush()
  assert.equal(fakeRes.statusCode, 403)
  assert.equal(deviceLookups, 0)
})
