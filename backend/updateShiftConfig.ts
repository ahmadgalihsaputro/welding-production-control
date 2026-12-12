import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
async function main() {
  const result = await prisma.shiftConfig.updateMany({
    where: { name: 'Shift 1' },
    data: { maxOvertimeMinutes: 200 }
  })
  console.log(JSON.stringify(result, null, 2))
}
main().finally(() => prisma.$disconnect())