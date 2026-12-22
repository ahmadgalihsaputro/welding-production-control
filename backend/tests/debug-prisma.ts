import { TEST_DB } from './helpers/testDbGuard.js'
import { afterDatabasePreflight } from './helpers/testDbUrl.js'

const { prisma } = await import('../src/shared/prisma.js')

console.error('[DEBUG] Prisma client created, testing connection...')

try {
  const dbName = await afterDatabasePreflight(TEST_DB.name, async () => {
    const rows = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`
    return rows[0]?.name
  }, () => undefined)
  console.error('[DEBUG] Connected to:', dbName)
} finally {
  await prisma.$disconnect()
}
