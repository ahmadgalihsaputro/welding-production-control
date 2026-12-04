import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('=== APPLYING REMAINING FIXES ===\n')

  // ============================================================
  // FIX 4: Create 9 Missing Routing (minimal 1-step)
  // ============================================================
  const allProdParts = await prisma.productionPart.findMany({ select: { partNumber: true, packaging: true } })
  const existingRouting = new Set((await prisma.routing.findMany({ select: { partNumber: true } })).map(r => r.partNumber))
  const partsForRouting = allProdParts.filter(p => !existingRouting.has(p.partNumber))

  const partsWithProcess = await prisma.productionPart.findMany({
    where: { partNumber: { in: partsForRouting.map(p => p.partNumber) } },
    select: { partNumber: true, process: true, line: true }
  })

  console.log('--- Creating Routing ---')
  const today = new Date().toISOString().split('T')[0]
  for (const p of partsWithProcess) {
    const steps = [{ step: 1, process: p.process, line: p.line, cycleTime: 0, description: `Auto-generated routing for ${p.partNumber}` }]
    await prisma.routing.create({
      data: {
        partNumber: p.partNumber,
        model: p.partNumber.startsWith('5220') ? 'RN' : 'RNE',
        version: '1.0',
        effectiveDate: today,
        steps: JSON.stringify(steps),
        status: 'active',
      }
    })
    console.log(`  CREATED ${p.partNumber} (process=${p.process})`)
  }

  // ============================================================
  // FIX 5: Create Missing ScheduleItem
  // ============================================================
  const existingSchedule = new Set((await prisma.scheduleItem.findMany({ select: { partNumber: true } })).map(s => s.partNumber))
  const partsForSchedule = partsForRouting.filter(p => !existingSchedule.has(p.partNumber))

  console.log('\n--- Creating ScheduleItem ---')
  for (const p of partsForSchedule) {
    const prodPart = await prisma.productionPart.findUnique({ where: { partNumber: p.partNumber }, select: { maxStore: true, line: true, packaging: true } })
    const model = p.partNumber.startsWith('5220') ? 'RN' : 'RNE'
    const target = prodPart?.maxStore ?? prodPart?.packaging * 4 ?? 100
    await prisma.scheduleItem.create({
      data: {
        partNumber: p.partNumber,
        model,
        target,
        actual: 0,
        status: 'waiting',
        shift: 1,
        dueTime: '08:00',
        line: prodPart?.line ?? 'Robot G',
      }
    })
    console.log(`  CREATED ${p.partNumber} (target=${target})`)
  }

  // ============================================================
  // VERIFICATION
  // ============================================================
  console.log('\n=== VERIFICATION ===')
  const counts = await prisma.$transaction([
    prisma.productionPart.count(),
    prisma.stockItem.count(),
    prisma.kanbanPartConfig.count(),
    prisma.routing.count(),
    prisma.scheduleItem.count(),
    prisma.stockItem.count({ where: { productionPart: null } }),
  ])

  console.log(`ProductionPart: ${counts[0]}`)
  console.log(`StockItem: ${counts[1]}`)
  console.log(`KanbanPartConfig: ${counts[2]}`)
  console.log(`Routing: ${counts[3]}`)
  console.log(`ScheduleItem: ${counts[4]}`)
  console.log(`Orphan StockItem: ${counts[5]} (should be 0)`)

  // Verify each ProductionPart has kanban, routing, schedule
  console.log('\n=== PER-PART CHECK ===')
  const allParts = await prisma.productionPart.findMany({ select: { partNumber: true } })
  for (const p of allParts) {
    const model = p.partNumber.startsWith('5220') ? 'RN' : 'RNE'
    const [kanban, routing, schedule] = await Promise.all([
      prisma.kanbanPartConfig.findUnique({ where: { partNumber_model: { partNumber: p.partNumber, model } } }),
      prisma.routing.findFirst({ where: { partNumber: p.partNumber } }),
      prisma.scheduleItem.findFirst({ where: { partNumber: p.partNumber } }),
    ])
    const missing = []
    if (!kanban) missing.push('Kanban')
    if (!routing) missing.push('Routing')
    if (!schedule) missing.push('Schedule')
    if (missing.length > 0) {
      console.log(`  ${p.partNumber}: MISSING ${missing.join(', ')}`)
    }
  }

  await prisma.$disconnect()
  console.log('\n=== DONE ===')
}

main().catch(async (e) => {
  console.error('ERROR:', e)
  await prisma.$disconnect()
  process.exit(1)
})