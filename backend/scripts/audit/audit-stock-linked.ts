import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const stockItems = await prisma.stockItem.findMany({
  include: { productionPart: true }
})

const linkedStock = stockItems.filter(s => s.productionPart)
const orphanStock = stockItems.filter(s => !s.productionPart)

console.log('=== StockItem WITH ProductionPart Link ===')
console.log(JSON.stringify(linkedStock.map(s => ({
  partNumber: s.partNumber,
  category: s.category,
  prodPart: s.productionPart ? {
    partNumber: s.productionPart.partNumber,
    type: s.productionPart.type,
    line: s.productionPart.line,
    process: s.productionPart.process,
    status: s.productionPart.status
  } : null
})), null, 2))

console.log('\n=== StockItem WITHOUT ProductionPart Link (ORPHAN) ===')
console.log(JSON.stringify(orphanStock.map(s => ({
  partNumber: s.partNumber,
  category: s.category,
  packaging: s.packaging,
  store: s.store
})), null, 2))

// Check what ProductionPart categories SHOULD exist
const prodTypes = await prisma.productionPart.findMany({
  select: { type: true }
})
const typeCounts: Record<string, number> = {}
for (const t of prodTypes) {
  typeCounts[t.type] = (typeCounts[t.type] || 0) + 1
}
console.log('\n=== ProductionPart Types ===')
console.log(JSON.stringify(typeCounts, null, 2))

// Check if StockItem categories match ProductionPart types
const stockCategories = await prisma.stockItem.findMany({
  select: { category: true }
})
const stockCatCounts: Record<string, number> = {}
for (const c of stockCategories) {
  stockCatCounts[c.category] = (stockCatCounts[c.category] || 0) + 1
}
console.log('\n=== StockItem Categories ===')
console.log(JSON.stringify(stockCatCounts, null, 2))

// Check BOM component vs StockItem
const bomComponents = await prisma.bomComponent.findMany()
const bomCompSet = new Set(bomComponents.map(b => b.componentPartNumber))

const componentsNotInStock = [...bomCompSet].filter(pn => {
  return !stockItems.some(s => s.partNumber === pn)
})
console.log('\n=== BOM Components NOT in StockItem ===')
console.log(JSON.stringify([...new Set(componentsNotInStock)], null, 2))

await prisma.$disconnect()