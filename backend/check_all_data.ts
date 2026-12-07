import { prisma } from './src/lib/prisma.js'

const tables = [
  { name: 'User', fn: () => prisma.user.count() },
  { name: 'ProductionPart', fn: () => prisma.productionPart.count() },
  { name: 'StockItem', fn: () => prisma.stockItem.count() },
  { name: 'StockLedger', fn: () => prisma.stockLedger.count() },
  { name: 'QueueItem', fn: () => prisma.queueItem.count() },
  { name: 'CompletedBox', fn: () => prisma.completedBox.count() },
  { name: 'ProductionRequest', fn: () => prisma.productionRequest.count() },
  { name: 'CollectPlan', fn: () => prisma.collectPlan.count() },
  { name: 'KanbanPartConfig', fn: () => prisma.kanbanPartConfig.count() },
  { name: 'BomComponent', fn: () => prisma.bomComponent.count() },
  { name: 'WorkArea', fn: () => prisma.workArea.count() },
  { name: 'ShiftConfig', fn: () => prisma.shiftConfig.count() },
]

for (const t of tables) {
  const count = await t.fn()
  console.log(`${t.name}: ${count}`)
}

await prisma.$disconnect()