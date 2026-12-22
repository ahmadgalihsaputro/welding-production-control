// Test server terisolasi untuk tests/db.
//
// Urutan penting:
// 1. Guard memvalidasi WPC_TEST_DATABASE_URL tanpa mengubah environment.
// 2. Modul aplikasi baru di-import setelah preflight Prisma.
// 3. Sebelum listen, preflight diulang lewat PrismaClient milik aplikasi itu
//    sendiri — bukan probe terpisah. Setelah itu server listen di port ephemeral.
//
// Jangan pernah menjalankan modul ini tanpa WPC_TEST_DB=1 + WPC_TEST_DATABASE_URL.

import { TEST_DB } from './testDbGuard.js'
import { afterDatabasePreflight } from './testDbUrl.js'
import type { AddressInfo } from 'node:net'
import { registerHooks } from 'node:module'

export interface TestServer {
  baseUrl: string
  close: () => Promise<void>
}

export async function startTestServer(options: { simulateStage4BusinessApproval?: boolean } = {}): Promise<TestServer> {
  const { prisma } = await import('../../src/shared/prisma.js')

  try {
    // Preflight pada koneksi yang benar-benar dipakai aplikasi.
    await afterDatabasePreflight(TEST_DB.name, async () => {
      const rows = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`
      return rows[0]?.name
    }, () => undefined)

    // Exercise post-activation behavior only in the preflighted test process.
    // RBAC, configuration checks, DB transactions and the real release handler remain in place.
    const hook = options.simulateStage4BusinessApproval ? registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier !== '../middleware/stage4Operations.js' ||
            !context.parentURL?.endsWith('/modules/weekly-plan/weeklyPlanRoutes.ts')) {
          return nextResolve(specifier, context)
        }
        const { url } = nextResolve(specifier, context)
        const module = `
          export * from ${JSON.stringify(url)}
          export const requireStage4Operations = (_req, _res, next) => next()
          export const guardStage4Calculation = requireStage4Operations
          export const stage4ReadinessBlockers = (technical = []) =>
            [...technical].filter((blocker) => !blocker.startsWith('STAGE4_OPERATIONS_DISABLED:'))
        `
        return { url: `data:text/javascript,${encodeURIComponent(module)}`, shortCircuit: true }
      },
    }) : undefined
    const { default: app } = await import('../../src/app.js').finally(() => hook?.deregister())

    const server = app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve)
      server.once('error', reject)
    })

    const { port } = server.address() as AddressInfo
    if (!port || port === 4000) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      throw new Error(`[test-server] port tidak valid/ephemeral: ${port}. Server tidak boleh memakai 4000.`)
    }

    let closed = false
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      close: async () => {
        if (closed) return
        closed = true
        server.closeAllConnections?.()
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()))
        })
        await prisma.$disconnect()
      },
    }
  } catch (error) {
    await prisma.$disconnect().catch(() => undefined)
    throw error
  }
}
