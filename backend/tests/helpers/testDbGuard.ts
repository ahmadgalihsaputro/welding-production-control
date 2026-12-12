// Guard database test. WAJIB di-import paling awal oleh setiap test di tests/db.
// Tidak ada fallback: tanpa env test yang valid, proses berhenti sebelum PrismaClient dibuat.
// Catatan: modul ini sengaja tidak mengimpor src/config atau src/lib/prisma, karena keduanya
// membaca DATABASE_URL saat import.

import { assertSafeTestDatabaseUrl, type TestDatabaseTarget } from './testDbUrl.js'

function fail(message: string): never {
  console.error(`[test-db-guard] DITOLAK: ${message}`)
  process.exit(1)
}

if (process.env.WPC_TEST_DB !== '1') {
  fail('WPC_TEST_DB=1 wajib. Test database tidak boleh dijalankan tanpa penanda eksplisit.')
}

let target: TestDatabaseTarget
try {
  target = assertSafeTestDatabaseUrl(process.env.WPC_TEST_DATABASE_URL)
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}

// Set sebelum modul aplikasi (dan dotenv) di-import. dotenv tidak menimpa env yang sudah ada.
process.env.DATABASE_URL = target.url
process.env.JWT_SECRET ??= 'wpc-test-secret'

const { PrismaClient } = await import('@prisma/client')
const probe = new PrismaClient({ datasources: { db: { url: target.url } } })
try {
  const rows = await probe.$queryRawUnsafe<Array<{ current_database: string }>>(
    'SELECT current_database() AS current_database',
  )
  const actual = rows[0]?.current_database
  if (actual !== target.name) {
    fail(`current_database() = ${actual}, diharapkan ${target.name}.`)
  }
} catch (error) {
  fail(`koneksi ke database test gagal: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await probe.$disconnect()
}

export const TEST_DB = {
  name: target.name,
  host: target.host,
  port: target.port,
}
