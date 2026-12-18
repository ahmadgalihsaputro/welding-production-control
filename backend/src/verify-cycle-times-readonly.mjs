import { PrismaClient } from '@prisma/client'

// Read-only cycle-time report. No auto-run, no writes, no expected truth.
// Usage (explicit test-database URL only):
//   WPC_VERIFY_DATABASE_URL=postgresql://...@127.0.0.1:5432/wpc_test_name?schema=public WPC_VERIFY_CYCLE_TIME_READONLY=1 node backend/src/verify-cycle-times-readonly.mjs
// Optional filter:
//   WPC_VERIFY_PART_NUMBERS=5220AU50,5220BA42
// Safety: refuses to run without explicit opt-in.

if (process.env.WPC_VERIFY_CYCLE_TIME_READONLY !== '1') {
  console.error('Refused: set WPC_VERIFY_CYCLE_TIME_READONLY=1 to run this read-only report.')
  process.exit(2)
}

const databaseUrl = process.env.WPC_VERIFY_DATABASE_URL
if (!databaseUrl) {
  console.error('Refused: WPC_VERIFY_DATABASE_URL must point to an isolated test database.')
  process.exit(2)
}

const database = new URL(databaseUrl)
if (
  !['localhost', '127.0.0.1', '::1'].includes(database.hostname) ||
  !database.pathname.slice(1).startsWith('wpc_test_') ||
  database.searchParams.get('schema') !== 'public'
) {
  console.error('Refused: verifier only accepts localhost wpc_test_* databases with schema=public.')
  process.exit(2)
}

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

const filter = (process.env.WPC_VERIFY_PART_NUMBERS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

try {
  const parts = await prisma.productionPart.findMany({
    where: filter.length > 0 ? { partNumber: { in: filter } } : undefined,
    select: { partNumber: true, line: true, type: true, status: true, cycleTime: true, packaging: true },
    orderBy: [{ line: 'asc' }, { type: 'asc' }, { partNumber: 'asc' }],
  })

  console.log('Cycle Time Report (read-only)')
  console.log('count=' + parts.length)
  for (const p of parts) {
    console.log([p.partNumber, p.line, p.type, p.status, `cycleTime=${p.cycleTime ?? 'NULL'}`, `packaging=${p.packaging ?? 'NULL'}`].join('\t'))
  }
} catch (error) {
  console.error('ERROR:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
