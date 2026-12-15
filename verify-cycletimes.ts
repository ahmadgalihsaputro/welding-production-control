import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
const partNumbers = ['5220AU50', '5220BA42', '75110B000P', '75110C000P', '75114W000P']
try {
  const parts = await prisma.partMaster.findMany({
    where: { partNumber: { in: partNumbers } },
    select: { partNumber: true, cycleTime: true }
  })
  for (const p of parts) {
    console.log(`${p.partNumber} = ${p.cycleTime}`)
  }
} finally {
  await prisma.$disconnect()
}