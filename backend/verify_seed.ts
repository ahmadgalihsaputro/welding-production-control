import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

console.log('=== ProductionModel ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "ProductionModel"'), null, 2))

console.log('\n=== ProductionPart ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "ProductionPart"'), null, 2))

console.log('\n=== StockItem ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "StockItem"'), null, 2))

console.log('\n=== BomComponent ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "BomComponent"'), null, 2))

console.log('\n=== KanbanConfig ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "KanbanConfig"'), null, 2))

console.log('\n=== WorkArea ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "WorkArea"'), null, 2))

console.log('\n=== ShiftConfig ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "ShiftConfig"'), null, 2))

console.log('\n=== InventoryLocation ===')
console.log(JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "InventoryLocation"'), null, 2))

await prisma.$disconnect()