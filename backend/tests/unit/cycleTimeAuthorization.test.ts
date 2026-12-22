import assert from 'node:assert/strict'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { after, before, test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'

const secret = 'cycle-time-authorization-unit-test'
const calls: string[] = []
const prismaFixture = {
  user: {
    findUnique: async ({ where }: { where: { id: string } }) => ({
      id: where.id, role: where.id, status: 'active', workAreas: [], partSkills: [],
      shiftMode: 'non_shift',
    }),
  },
  productionModel: { findMany: async () => { calls.push('model lookup'); return [{ code: 'MODEL-A' }] } },
  productionPart: {
    findUnique: async () => { calls.push('part lookup'); return null },
    update: async () => { calls.push('part write'); throw new Error('Unexpected part write') },
  },
  $transaction: () => { calls.push('transaction'); throw new Error('Unexpected transaction') },
}
Object.assign(globalThis, { cycleTimeAuthorizationPrisma: prismaFixture })
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/prisma.js')) {
      return {
        url: 'data:text/javascript,export const prisma = globalThis.cycleTimeAuthorizationPrisma',
        shortCircuit: true,
      }
    }
    if (specifier === '../config/env.js' && context.parentURL?.endsWith('/middleware/auth.ts')) {
      return {
        url: `data:text/javascript,export const env = { jwtSecret: ${JSON.stringify(secret)} }`,
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})
const { default: router } = await import('../../src/modules/master/master.js').finally(() => hook.deregister())

const app = express()
app.use(express.json())
app.use('/api/master', router)
let server: ReturnType<typeof app.listen>
let baseUrl: string

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  baseUrl = `http://127.0.0.1:${address.port}/api/master`
})

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  Reflect.deleteProperty(globalThis, 'cycleTimeAuthorizationPrisma')
})

test('A-07 denies protected fields before Master Data lookups, transactions or writes', async () => {
  const writes = [
    { method: 'PATCH', path: '/cycle-time/FIXTURE', body: { secondsPerPiece: 12 } },
    { method: 'PATCH', path: '/parts/FIXTURE', body: { cycleTime: null } },
    { method: 'PATCH', path: '/parts/FIXTURE', body: { cycleGroupId: null } },
    { method: 'POST', path: '/parts', body: {
      partNumber: 'FIXTURE', line: 'Robot G', process: 'Welding', type: 'Assy',
      models: ['MODEL-A'], cycleTime: 12,
    } },
  ]
  for (const role of ['leader', 'management', 'operator_assy', undefined]) {
    for (const { method, path, body } of writes) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(role ? { Authorization: `Bearer ${jwt.sign({ sub: role }, secret)}` } : {}),
        },
        body: JSON.stringify(body),
      })
      await response.json()
      assert.equal(response.status, role ? 403 : 401, `${role ?? 'anonymous'} ${method} ${path}`)
      assert.deepEqual(calls, [])
    }
  }
})
