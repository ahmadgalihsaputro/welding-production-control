import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const tables = [
  '"ProductionPart"', '"StockItem"', '"QueueItem"', '"CompletedBox"', 
  '"ProductionRequest"', '"CollectPlan"', '"KanbanPartConfig"', 
  '"BomComponent"', '"WorkArea"', '"ShiftConfig"', '"User"', 
  '"KanbanConfig"', '"ProductionModel"', '"InventoryLocation"',
  '"AppSetting"', '"Device"'
]

for (const t of tables) {
  try {
    const result = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::text as count FROM ${t}`)
    console.log(t.replace(/"/g, '') + ': ' + JSON.stringify(result))
  } catch (e) {
    console.log(t + ': ERROR - ' + e.message)
  }
}

await prisma.$disconnect()