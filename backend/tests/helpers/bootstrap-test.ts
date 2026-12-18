import { PrismaClient } from '@prisma/client'

const isolatedPrismaMarker = Symbol.for('wpc.integration.prismaLoaded')
console.error('[BOOTSTRAP-TEST] Before PrismaClient creation, marker:', Reflect.get(globalThis, isolatedPrismaMarker))

const prisma = new PrismaClient({ datasourceUrl: process.env.WPC_TEST_DATABASE_URL })
console.error('[BOOTSTRAP-TEST] After PrismaClient creation, marker:', Reflect.get(globalThis, isolatedPrismaMarker))

try {
  const rows = await prisma.$queryRaw`SELECT current_database() as name`
  console.log('Database:', rows[0].name)
} finally {
  await prisma.$disconnect()
}