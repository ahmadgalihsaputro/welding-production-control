import { afterDatabasePreflight, prepareTestDatabase } from './testDbUrl.js'
import { TEST_JWT_SECRET } from './testDbIsolation.js'

export { TEST_JWT_SECRET }

const targetSlot = Symbol.for('wpc.integration.datasource')
const target = prepareTestDatabase(process.env)

// Verify bootstrap already registered hooks and set the datasource URL.
if (!Reflect.has(globalThis, targetSlot)) {
  throw new Error('Test bootstrap did not initialize: wpc.integration.datasource not set.')
}
if (Reflect.get(globalThis, targetSlot) !== target.url) {
  throw new Error('Test bootstrap datasource URL mismatch.')
}

const { PrismaClient } = await import('@prisma/client')
const probe = new PrismaClient({ datasourceUrl: target.url })
try {
  await afterDatabasePreflight(target.name, async () => {
    const rows = await probe.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`
    return rows[0]?.name
  }, () => undefined)
} finally {
  await probe.$disconnect()
}

export const TEST_DB = { name: target.name, host: target.host, port: target.port }
