import { prisma } from '../../src/shared/prisma.js'

const users = await prisma.user.findMany({
  select: { id: true, username: true, employeeId: true, name: true, role: true, roleLabel: true, status: true }
})
console.log(JSON.stringify(users, null, 2))
await prisma.$disconnect()