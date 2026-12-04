import { PrismaClient, PartCategory } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('=== APPLYING FIXES ===\n')

  // ============================================================
  // FIX 1: Create 17 ProductionPart for orphan StockItems
  // ============================================================
  const newParts = [
    { partNumber: '5220K816',   type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.H',  packaging: 50,  maxStore: 100,  cycleTime: 5, status: 'active' },
    { partNumber: '50162E060P', type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.M',  packaging: 90,  maxStore: 180,  cycleTime: 5, status: 'active' },
    { partNumber: '5220AU54',   type: PartCategory.Press_Part,  line: 'Robot G', process: 'SPW.1', packaging: 40,  maxStore: 80,   cycleTime: 5, status: 'active' },
    { partNumber: '5220K810',   type: PartCategory.Press_Part,  line: 'Robot G', process: 'SPW.1', packaging: 50,  maxStore: 100,  cycleTime: 5, status: 'active' },
    { partNumber: '5220K828',   type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.G',  packaging: 30,  maxStore: 60,   cycleTime: 5, status: 'active' },
    { partNumber: '5220BA54',   type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.D',  packaging: 40,  maxStore: 80,   cycleTime: 5, status: 'active' },
    { partNumber: '5220K837',   type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.D',  packaging: 40,  maxStore: 80,   cycleTime: 5, status: 'active' },
    { partNumber: '75134C000P', type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.D',  packaging: 20,  maxStore: 40,   cycleTime: 5, status: 'active' },
    { partNumber: '751C4W010P', type: PartCategory.Press_Part,  line: 'Robot G', process: 'SPW.1', packaging: 30,  maxStore: 60,   cycleTime: 5, status: 'active' },
    { partNumber: '50122W000P', type: PartCategory.Press_Part,  line: 'Robot G', process: 'SS.H',  packaging: 50,  maxStore: 100,  cycleTime: 5, status: 'active' },
    { partNumber: '4650C745',   type: PartCategory.Child_Part,  line: 'Robot G', process: 'RB.G',  packaging: 300, maxStore: 300,  cycleTime: 5, status: 'active' },
    { partNumber: 'MF198036',   type: PartCategory.Bolt,        line: 'Robot G', process: 'Common', packaging: 2500, maxStore: 2500, cycleTime: 1, status: 'active' },
    { partNumber: 'MF927320',   type: PartCategory.Bolt,        line: 'Robot G', process: 'Common', packaging: 3200, maxStore: 3200, cycleTime: 1, status: 'active' },
    { partNumber: 'MF927420',   type: PartCategory.Bolt,        line: 'Robot G', process: 'Common', packaging: 3200, maxStore: 3200, cycleTime: 1, status: 'active' },
    { partNumber: 'MF927522',   type: PartCategory.Nut,         line: 'Robot G', process: 'Common', packaging: 800,  maxStore: 800,  cycleTime: 1, status: 'active' },
    { partNumber: 'MF927550',   type: PartCategory.Nut,         line: 'Robot G', process: 'Common', packaging: 900,  maxStore: 900,  cycleTime: 1, status: 'active' },
    { partNumber: 'MU000366',   type: PartCategory.Nut,         line: 'Robot G', process: 'Common', packaging: 250,  maxStore: 250,  cycleTime: 1, status: 'active' },
  ]

  console.log('--- Creating 17 ProductionPart ---')
  for (const p of newParts) {
    const existing = await prisma.productionPart.findUnique({ where: { partNumber: p.partNumber } })
    if (existing) {
      console.log(`  SKIP ${p.partNumber} (already exists)`)
    } else {
      await prisma.productionPart.create({ data: p })
      console.log(`  CREATED ${p.partNumber} (${p.type})`)
    }
  }

  // ============================================================
  // FIX 2: Link 17 StockItems to new ProductionPart
  // ============================================================
  console.log('\n--- Linking 17 StockItems to ProductionPart ---')
  for (const p of newParts) {
    const stock = await prisma.stockItem.findUnique({ where: { partNumber: p.partNumber } })
    if (stock && !stock.productionPartId) {
      await prisma.stockItem.update({
        where: { partNumber: p.partNumber },
        data: { productionPart: { connect: { partNumber: p.partNumber } } }
      })
      console.log(`  LINKED ${p.partNumber}`)
    } else if (stock?.productionPartId) {
      console.log(`  SKIP ${p.partNumber} (already linked)`)
    } else {
      console.log(`  WARN ${p.partNumber} (StockItem not found)`)
    }
  }

  // ============================================================
  // FIX 3: Create 12 Missing KanbanPartConfig
  // ============================================================
  const allProdParts = await prisma.productionPart.findMany({ select: { partNumber: true, packaging: true } })
  const existingKanban = new Set((await prisma.kanbanPartConfig.findMany({ select: { partNumber: true } })).map(k => k.partNumber))

  const missingKanban = allProdParts.filter(p => !existingKanban.has(p.partNumber))

  console.log('\n--- Creating 12 KanbanPartConfig ---')
  for (const p of missingKanban) {
    const model = p.partNumber.startsWith('5220') ? 'RN' : 'RNE'
    await prisma.kanbanPartConfig.create({
      data: {
        partNumber: p.partNumber,
        model,
        quantity: p.packaging,
        storeLocation: 'R-G/A/01',
        kanbanType: 'Reguler',
        nextProcess: 'Inspection',
      }
    })
    console.log(`  CREATED ${p.partNumber} (model=${model}, qty=${p.packaging})`)
  }

  // ============================================================
  // FIX 4: Create 9 Missing Routing (minimal 1-step)
  // ============================================================
  const existingRouting = new Set((await prisma.routing.findMany({ select: { partNumber: true } })).map(r => r.partNumber))
  const partsForRouting = allProdParts.filter(p => !existingRouting.has(p.partNumber))

  // Get process from ProductionPart for each
  const partsWithProcess = await prisma.productionPart.findMany({
    where: { partNumber: { in: partsForRouting.map(p => p.partNumber) } },
    select: { partNumber: true, process: true, line: true }
  })

  console.log('\n--- Creating 9 Routing (1-step minimal) ---')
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
  // FIX 5: Create 9 Missing ScheduleItem
  // ============================================================
  const existingSchedule = new Set((await prisma.scheduleItem.findMany({ select: { partNumber: true } })).map(s => s.partNumber))
  const partsForSchedule = partsForRouting.filter(p => !existingSchedule.has(p.partNumber))

  console.log('\n--- Creating 9 ScheduleItem ---')
  for (const p of partsForSchedule) {
    const prodPart = await prisma.productionPart.findUnique({ where: { partNumber: p.partNumber }, select: { maxStore: true, line: true } })
    const model = p.partNumber.startsWith('5220') ? 'RN' : 'RNE'
    await prisma.scheduleItem.create({
      data: {
        partNumber: p.partNumber,
        model,
        targetQty: prodPart?.maxStore ?? p.packaging * 4,
        line: prodPart?.line ?? 'Robot G',
        status: 'pending',
      }
    })
    console.log(`  CREATED ${p.partNumber} (targetQty=${prodPart?.maxStore ?? p.packaging * 4})`)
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

  await prisma.$disconnect()
  console.log('\n=== DONE ===')
}

main().catch(async (e) => {
  console.error('ERROR:', e)
  await prisma.$disconnect()
  process.exit(1)
})