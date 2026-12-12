import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
async function main() {
  const shifts = await prisma.shiftConfig.findMany({ 
    select: { name: true, start: true, end: true, workHours: true, maxOvertimeMinutes: true } 
  })
  console.log(JSON.stringify(shifts, null, 2))
}
main().finally(() => prisma.$disconnect())