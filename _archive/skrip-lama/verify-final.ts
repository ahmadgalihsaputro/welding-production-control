import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('=== FINAL VERIFICATION ===\n')

  const counts = await prisma.$transaction([
    prisma.productionPart.count(),
    prisma.stockItem.count(),
    prisma.kanbanPartConfig.count(),
    prisma.routing.count(),
    prisma.scheduleItem.count(),
    prisma.stockItem.count({ where: { productionPart: null } }),
    prisma.bomComponent.count(),
    prisma.queueItem.count(),
    prisma.completedBox.count(),
    prisma.ledgerEntry.count(),
  ])

  console.log('--- Table Counts ---')
  console.log(`ProductionPart:     ${counts[0]}`)
  console.log(`StockItem:          ${counts[1]}`)
  console.log(`KanbanPartConfig:   ${counts[2]}`)
  console.log(`Routing:            ${counts[3]}`)
  console.log(`ScheduleItem:       ${counts[4]}`)
  console.log(`Orphan StockItem:   ${counts[5]} (should be 0)`)
  console.log(`BOM Component:      ${counts[6]}`)
  console.log(`QueueItem:          ${counts[7]}`)
  console.log(`CompletedBox:       ${counts[8]}`)
  console.log(`LedgerEntry:        ${counts[9]}`)

  console.log('\n--- Per-Part Completeness ---')
  const allParts = await prisma.productionPart.findMany({ 
    select: { partNumber: true, type: true, line: true, process: true, packaging: true, maxStore: true, status: true } 
  })

  let complete = 0
  let incomplete = 0

  for (const p of allParts) {
    const model = p.partNumber.startsWith('5220') ? 'RN' : 'RNE'
    const [kanban, routing, schedule, stock] = await Promise.all([
      prisma.kanbanPartConfig.findUnique({ where: { partNumber_model: { partNumber: p.partNumber, model } } }),
      prisma.routing.findFirst({ where: { partNumber: p.partNumber } }),
      prisma.scheduleItem.findFirst({ where: { partNumber: p.partNumber } }),
      prisma.stockItem.findUnique({ where: { partNumber: p.partNumber } }),
    ])

    const missing = []
    if (!kanban) missing.push('Kanban')
    if (!routing) missing.push('Routing')
    if (!schedule) missing.push('Schedule')
    if (!stock) missing.push('StockItem')
    if (stock && !stock.productionPartId) missing.push('StockLink')

    if (missing.length === 0) {
      complete++
    } else {
      incomplete++
      console.log(`  ${p.partNumber} (${p.type}): MISSING ${missing.join(', ')}`)
    }
  }

  console.log(`\nComplete: ${complete}/31, Incomplete: ${incomplete}/31`)

  console.log('\n--- Referential Integrity ---')
  // QueueItem partNumbers in ProductionPart
  const queueItems = await prisma.queueItem.findMany({ select: { partNumber: true } })
  const queueOrphans = queueItems.filter(q => !allParts.some(p => p.partNumber === q.partNumber))
  console.log(`QueueItem orphan: ${queueOrphans.length}`)

  // CompletedBox
  const boxes = await prisma.completedBox.findMany({ select: { partNumber: true } })
  const boxOrphans = boxes.filter(b => !allParts.some(p => p.partNumber === b.partNumber))
  console.log(`CompletedBox orphan: ${boxOrphans.length}`)

  // LedgerEntry
  const ledgers = await prisma.ledgerEntry.findMany({ select: { partNumber: true } })
  const ledgerOrphans = ledgers.filter(l => !allParts.some(p => p.partNumber === l.partNumber))
  console.log(`LedgerEntry orphan: ${ledgerOrphans.length}`)

  // KanbanPartConfig
  const kanbans = await prisma.kanbanPartConfig.findMany({ select: { partNumber: true } })
  const kanbanOrphans = kanbans.filter(k => !allParts.some(p => p.partNumber === k.partNumber))
  console.log(`KanbanPartConfig orphan: ${kanbanOrphans.length}`)

  // Routing
  const routings = await prisma.routing.findMany({ select: { partNumber: true } })
  const routingOrphans = routings.filter(r => !allParts.some(p => p.partNumber === r.partNumber))
  console.log(`Routing orphan: ${routingOrphans.length}`)

  // BOM components in StockItem
  const bomComponents = await prisma.bomComponent.findMany({ select: { componentPartNumber: true } })
  const stockNumbers = new Set((await prisma.stockItem.findMany({ select: { partNumber: true } })).map(s => s.partNumber))
  const bomOrphans = [...new Set(bomComponents.map(b => b.componentPartNumber))].filter(pn => !stockNumbers.has(pn))
  console.log(`BOM component NOT in StockItem: ${bomOrphans.length}`)

  await prisma.$disconnect()
  console.log('\n=== VERIFICATION COMPLETE ===')
}

main().catch(async (e) => {
  console.error('ERROR:', e)
  await prisma.$disconnect()
  process.exit(1)
})