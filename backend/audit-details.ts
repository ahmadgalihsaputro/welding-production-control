import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

// Get all ProductionPart partNumbers
const prodParts = await prisma.productionPart.findMany({
  select: { partNumber: true, line: true, type: true, process: true, status: true }
})

const prodPartNumbers = prodParts.map(p => p.partNumber)
const prodPartSet = new Set(prodPartNumbers)

// Get StockItems and check orphan status
const stockItems = await prisma.stockItem.findMany({
  select: { partNumber: true, description: true, category: true, productionPart: true }
})

const orphanStocks = stockItems.filter(s => !s.productionPart || s.productionPart.partNumber !== s.partNumber)

// Get Kanban configs
const kanbanConfigs = await prisma.kanbanPartConfig.findMany({
  select: { partNumber: true, model: true,quantity: true, storeLocation: true, nextProcess: true }
})
const kanbanPartNumbers = new Set(kanbanConfigs.map(k => k.partNumber))

// Get Routings
const routings = await prisma.routing.findMany({
  select: { partNumber: true, model: true, version: true, steps: true }
})
const routingPartNumbers = new Set(routings.map(r => r.partNumber))

// Get ScheduleItems
const scheduleItems = await prisma.scheduleItem.findMany({
  select: { partNumber: true }
})
const schedulePartNumbers = new Set(scheduleItems.map(s => s.partNumber))

// Get BOM parents and components
const [bomParents, bomComponents] = await Promise.all([
  prisma.bomComponent.findMany({ select: { parentPartNumber: true }, distinct: ['parentPartNumber'] }),
  prisma.bomComponent.findMany({ select: { componentPartNumber: true }, distinct: ['componentPartNumber'] })
])
const bomParentSet = new Set(bomParents.map(b => b.parentPartNumber))
const bomComponentSet = new Set(bomComponents.map(b => b.componentPartNumber))

console.log('=== ProductionPart Details ===')
console.log(JSON.stringify(prodPartNumbers.sort(), null, 2))

console.log('\n=== Parts Missing Kanban Config ===')
const noKanban = prodPartNumbers.filter(pn => !kanbanPartNumbers.has(pn))
console.log(JSON.stringify(noKanban, null, 2))

console.log('\n=== Parts Missing Routing ===')
const noRouting = prodPartNumbers.filter(pn => !routingPartNumbers.has(pn))
console.log(JSON.stringify(noRouting, null, 2))

console.log('\n=== Parts Missing Schedule ===')
const noSchedule = prodPartNumbers.filter(pn => !schedulePartNumbers.has(pn))
console.log(JSON.stringify(noSchedule, null, 2))

console.log('\n=== Orphan StockItems (no ProductionPart link) ===')
console.log(JSON.stringify(orphanStocks.map(s => ({ partNumber: s.partNumber, category: s.category })), null, 2))

console.log('\n=== StockItem PartNumbers NOT in ProductionPart ===')
const stockNotInProd = stockItems.map(s => s.partNumber).filter(pn => !prodPartSet.has(pn))
console.log(JSON.stringify([...new Set(stockNotInProd)], null, 2))

console.log('\n=== Kanban PartNumbers NOT in ProductionPart ===')
const kanbanNotInProd = kanbanConfigs.map(k => k.partNumber).filter(pn => !prodPartSet.has(pn))
console.log(JSON.stringify([...new Set(kanbanNotInProd)], null, 2))

console.log('\n=== Routing PartNumbers NOT in ProductionPart ===')
const routingNotInProd = routings.map(r => r.partNumber).filter(pn => !prodPartSet.has(pn))
console.log(JSON.stringify([...new Set(routingNotInProd)], null, 2))

console.log('\n=== Category Distribution in ProductionPart ===')
const categoryCount: Record<string, number> = {}
for (const p of prodParts) {
  categoryCount[p.type] = (categoryCount[p.type] || 0) + 1
}
console.log(JSON.stringify(categoryCount, null, 2))

console.log('\n=== Category Distribution in StockItem ===')
const stockCategoryCount: Record<string, number> = {}
for (const s of stockItems) {
  stockCategoryCount[s.category] = (stockCategoryCount[s.category] || 0) + 1
}
console.log(JSON.stringify(stockCategoryCount, null, 2))

console.log('\n=== Lines in ProductionPart ===')
const lineCount: Record<string, number> = {}
for (const p of prodParts) {
  lineCount[p.line] = (lineCount[p.line] || 0) + 1
}
console.log(JSON.stringify(lineCount, null, 2))

console.log('\n=== Status Distribution in ProductionPart ===')
const statusCount: Record<string, number> = {}
for (const p of prodParts) {
  statusCount[p.status] = (statusCount[p.status] || 0) + 1
}
console.log(JSON.stringify(statusCount, null, 2))

await prisma.$disconnect()