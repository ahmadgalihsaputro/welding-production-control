import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('=== CREATING MISSING SCHEDULEITEMS ===\n')

  const allProdParts = await prisma.productionPart.findMany({
    select: { partNumber: true, maxStore: true, line: true, packaging: true }
  })

  const existingSchedule = await prisma.scheduleItem.findMany({
    select: { partNumber: true }
  })
  const existingSet = new Set(existingSchedule.map(s => s.partNumber))

  const missing = allProdParts.filter(p => !existingSet.has(p.partNumber))
  console.log(`Found ${missing.length} parts missing ScheduleItem`)

  for (const p of missing) {
    const model = p.partNumber.startsWith('5220') ? 'RN' : 'RNE'
    const target = p.maxStore ?? p.packaging * 4 ?? 100
    await prisma.scheduleItem.create({
      data: {
        partNumber: p.partNumber,
        model,
        target,
        actual: 0,
        status: 'waiting',
        shift: 1,
        dueTime: '08:00',
        line: p.line,
      }
    })
    console.log(`  CREATED ${p.partNumber} (target=${target}, line=${p.line})`)
  }

  // Final verification
  const finalCount = await prisma.scheduleItem.count()
  console.log(`\n=== FINAL: ScheduleItem count = ${finalCount} ===`)

  await prisma.$disconnect()
}

main().catch(async (e) => {
  console.error('ERROR:', e)
  await prisma.$disconnect()
  process.exit(1)
})