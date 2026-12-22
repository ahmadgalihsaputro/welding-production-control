import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const prodPartNumbers = new Set((await prisma.productionPart.findMany({ select: { partNumber: true } })).map(p => p.partNumber))
const stockPartNumbers = new Set((await prisma.stockItem.findMany({ select: { partNumber: true } })).map(s => s.partNumber))
const kanbanPartNumbers = new Set((await prisma.kanbanPartConfig.findMany({ select: { partNumber: true } })).map(k => k.partNumber))
const routingPartNumbers = new Set((await prisma.routing.findMany({ select: { partNumber: true } })).map(r => r.partNumber))
const schedulePartNumbers = new Set((await prisma.scheduleItem.findMany({ select: { partNumber: true } })).map(s => s.partNumber))

// BOM analysis
const bomRows = await prisma.bomComponent.findMany()

const bomParents = new Set(bomRows.map(b => b.parentPartNumber))
const bomComponents = new Set(bomRows.map(b => b.componentPartNumber))

const prodNotInBom = [...prodPartNumbers].filter(pn => !bomParents.has(pn))
const stockNotInBom = [...stockPartNumbers].filter(pn => !bomComponents.has(pn))

console.log('=== ProductionPart NOT in BOM Parents (need BOM setup) ===')
console.log(JSON.stringify(prodNotInBom, null, 2))

console.log('\n=== StockItem NOT in BOM Components ===')
console.log(JSON.stringify([...stockNotInBom].sort(), null, 2))

// Check Assy/Sub_Assy that have BOM but might need more components
const assyParts = await prisma.productionPart.findMany({
  where: { OR: [{ type: 'Assy' }, { type: 'Sub_Assy' }] },
  select: { partNumber: true, type: true, line: true, process: true }
})

const bomByParent: Record<string, { parent: string, components: { partNumber: string, qty: number, isProd: boolean, category: string|null }[] }> = {}
for (const bom of bomRows) {
  const compStock = stockPartNumbers.has(bom.componentPartNumber)
  const compProd = prodPartNumbers.has(bom.componentPartNumber)
  const stock = await prisma.stockItem.findUnique({ where: { partNumber: bom.componentPartNumber }, select: { category: true } })
  if (!bomByParent[bom.parentPartNumber]) {
    bomByParent[bom.parentPartNumber] = { parent: bom.parentPartNumber, components: [] }
  }
  bomByParent[bom.parentPartNumber].components.push({
    partNumber: bom.componentPartNumber,
    qty: bom.quantityPerAssy,
    isProd: !!compProd,
    category: stock?.category ?? null
  })
}

console.log('\n=== BOM Structure by Parent ===')
for (const [parent, data] of Object.entries(bomByParent)) {
  console.log(JSON.stringify(data, null, 2))
}

// Check for ProductionPart that should have Kanban but don't
const prodWithType = await prisma.productionPart.findMany({
  select: { partNumber: true, type: true, packaging: true }
})

const prodMissingKanban = prodWithType.filter(p => {
  return !(kanbanPartNumbers.has(p.partNumber))
})
console.log('\n=== ProductionPart Missing KanbanConfig ===')
console.log(JSON.stringify(prodMissingKanban, null, 2))

// What's the difference between parts with/without packaging?
const withPackaging = prodWithType.filter(p => p.packaging != null)
const withoutPackaging = prodWithType.filter(p => p.packaging == null)

console.log('\n=== ProductionPart WITH packaging ===')
console.log(JSON.stringify(withPackaging, null, 2))
console.log('\n=== ProductionPart WITHOUT packaging ===')
console.log(JSON.stringify(withoutPackaging, null, 2))

await prisma.$disconnect()