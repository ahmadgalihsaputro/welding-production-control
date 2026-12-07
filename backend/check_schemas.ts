import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const schemas = await prisma.$queryRaw`SELECT schema_name FROM information_schema.schemata`
console.log('Schemas:', JSON.stringify(schemas, null, 2))

for (const s of schemas) {
  const schema = s.schema_name
  if (schema.startsWith('pg_') || schema === 'information_schema') continue
  try {
    const tables = await prisma.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema}`
    console.log(`\nSchema ${schema} tables:`, JSON.stringify(tables, null, 2))
    for (const t of tables) {
      try {
        const count = await prisma.$queryRawUnsafe(`SELECT COUNT(*) FROM "${schema}"."${t.table_name}"`)
        console.log(`  ${t.table_name}: ${JSON.stringify(count)}`)
      } catch (e) {
        console.log(`  ${t.table_name}: ERROR`)
      }
    }
  } catch (e) {
    console.log(`Schema ${schema}: ERROR - ${e.message}`)
  }
}

await prisma.$disconnect()