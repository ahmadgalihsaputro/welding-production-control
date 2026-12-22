import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
async function main() {
  const shifts = await prisma.shiftConfig.findMany({ 
    select: { name: true, maxOvertimeMinutes: true, active: true } 
  })
  console.log(JSON.stringify(shifts, null, 2))
}
main().finally(() => prisma.$disconnect())