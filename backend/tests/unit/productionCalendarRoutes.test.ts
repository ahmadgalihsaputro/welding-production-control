import assert from 'node:assert/strict'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { after, before, test } from 'node:test'
import express from 'express'

const settings = new Map<string, unknown>()
const prisma = {
  appSetting: {
    findUnique: async ({ where }: { where: { key: string } }) => (
      settings.has(where.key) ? { value: settings.get(where.key) } : null
    ),
    upsert: async ({ where, create, update }: {
      where: { key: string }
      create: { value: unknown }
      update: { value: unknown }
    }) => {
      const value = settings.has(where.key) ? update.value : create.value
      settings.set(where.key, value)
      return { value }
    },
  },
}
Object.assign(globalThis, { productionCalendarRoutePrisma: prisma })
const prismaMock = 'data:text/javascript,export const prisma = globalThis.productionCalendarRoutePrisma'
const authMock = `data:text/javascript,export const authenticate = (req, _res, next) => { req.user = { id: 'admin', role: 'admin' }; next() }; export const requireRole = () => (_req, _res, next) => next()`
const backupMock = `data:text/javascript,export class BackupBusyError extends Error {}; export const backupDir = ''; export const pruneExpiredBackups = async () => {}; export const readBackupSettings = async () => ({}); export const runBackup = async () => ({}); export const withBackupLock = async (fn) => fn()`
const printingMock = `data:text/javascript,export const getPrintingSettings = async () => ({}); export const printingSettingsSchema = { parse: (value) => value }`
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/prisma.js')) return { url: prismaMock, shortCircuit: true }
    if (specifier.endsWith('/middleware/auth.js')) return { url: authMock, shortCircuit: true }
    if (specifier === './backup.js') return { url: backupMock, shortCircuit: true }
    if (specifier.endsWith('/shared/printingSettings.js')) return { url: printingMock, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})
const { default: router } = await import('../../src/modules/settings/settings.js')
const app = express()
app.use(express.json())
app.use('/api/settings', router)
let server: ReturnType<typeof app.listen>
let baseUrl: string

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  baseUrl = `http://127.0.0.1:${address.port}/api/settings/production-calendar`
})

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  hook.deregister()
  Reflect.deleteProperty(globalThis, 'productionCalendarRoutePrisma')
})

test('production calendar GET returns Monday-Friday preview default without writing AppSetting', async () => {
  settings.clear()
  const response = await fetch(baseUrl)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    workdays: [1, 2, 3, 4, 5],
    holidays: [],
    collectiveLeave: [],
    workingOverrides: [],
    source: 'default',
  })
  assert.equal(settings.size, 0)
})

test('Admin saves production calendar and GET reads the same AppSetting value', async () => {
  settings.clear()
  const config = {
    workdays: [1, 2, 3, 4, 5],
    holidays: ['2026-12-25'],
    collectiveLeave: ['2026-12-24'],
    workingOverrides: ['2026-12-26'],
  }
  const savedResponse = await fetch(baseUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: config }),
  })
  assert.equal(savedResponse.status, 200)
  assert.equal((await savedResponse.json()).source, 'configured')

  const loadedResponse = await fetch(baseUrl)
  const loaded = await loadedResponse.json()
  assert.equal(loadedResponse.status, 200)
  assert.equal(loaded.source, 'configured')
  assert.deepEqual(loaded.workdays, config.workdays)
  assert.deepEqual(loaded.holidays, config.holidays)
  assert.deepEqual(loaded.collectiveLeave, config.collectiveLeave)
  assert.deepEqual(loaded.workingOverrides, config.workingOverrides)
  assert.equal(settings.size, 1)
  assert.ok(settings.has('production-calendar'))
})
