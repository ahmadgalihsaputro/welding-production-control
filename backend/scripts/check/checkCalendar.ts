import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
async function main() {
  const calendar = await prisma.appSetting.findUnique({ where: { key: 'production-calendar' } })
  console.log(JSON.stringify(calendar, null, 2))
}
main().finally(() => prisma.$disconnect())