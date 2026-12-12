// Test server terisolasi untuk tests/db.
//
// Urutan penting:
// 1. testDbGuard.js dievaluasi lebih dulu (static import). Guard memvalidasi
//    WPC_TEST_DATABASE_URL, menyetel process.env.DATABASE_URL, dan sudah
//    memastikan SELECT current_database() cocok.
// 2. Modul aplikasi (src/app.js dan src/lib/prisma.js) baru di-import dinamis
//    di dalam startTestServer(), sehingga PrismaClient singleton dibuat SETELAH
//    DATABASE_URL menunjuk database test.
// 3. Sebelum listen, preflight diulang lewat PrismaClient milik aplikasi itu
//    sendiri — bukan probe terpisah. Setelah itu server listen di port ephemeral.
//
// Jangan pernah menjalankan modul ini tanpa WPC_TEST_DB=1 + WPC_TEST_DATABASE_URL.

import './testDbGuard.js'

import { TEST_DB } from './testDbGuard.js'
import type { AddressInfo } from 'node:net'

export interface TestServer {
  baseUrl: string
  close: () => Promise<void>
}

export async function startTestServer(): Promise<TestServer> {
  const { prisma } = await import('../../src/lib/prisma.js')

  try {
    // Preflight pada koneksi yang benar-benar dipakai aplikasi.
    const rows = await prisma.$queryRawUnsafe<Array<{ current_database: string }>>(
      'SELECT current_database() AS current_database',
    )
    const actual = rows[0]?.current_database
    if (actual !== TEST_DB.name) {
      throw new Error(
        `[test-server] current_database() = ${actual}, diharapkan ${TEST_DB.name}. Server tidak dijalankan.`,
      )
    }

    const { default: app } = await import('../../src/app.js')

    const server = app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve)
      server.once('error', reject)
    })

    const { port } = server.address() as AddressInfo
    if (!port || port === 4000) {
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
