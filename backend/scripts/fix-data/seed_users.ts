import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

const users = [
  { employeeId: 'ADMIN001', username: 'admin', name: 'Administrator', email: 'admin@wpc.local', role: 'admin' as const, roleLabel: 'Admin', area: 'All', line: 'All', initials: 'ADM' },
  { employeeId: 'LEADER001', username: 'leader', name: 'Line Leader', email: 'leader@wpc.local', role: 'leader' as const, roleLabel: 'Leader', area: 'Robot G Assy', line: 'Robot G', initials: 'LDR' },
  { employeeId: 'OPR001', username: 'operator.assy', name: 'Operator Assy', email: 'opr.assy@wpc.local', role: 'operator_assy' as const, roleLabel: 'Operator Assy', area: 'Robot G Assy', line: 'Robot G', initials: 'OPA' },
  { employeeId: 'OPR002', username: 'operator.subassy', name: 'Operator Sub Assy', email: 'opr.subassy@wpc.local', role: 'operator_sub_assy' as const, roleLabel: 'Operator Sub Assy', area: 'Robot G Sub Assy', line: 'Robot G', initials: 'OPS' },
  { employeeId: 'OPR003', username: 'operator.both', name: 'Operator Both', email: 'opr.both@wpc.local', role: 'operator_both' as const, roleLabel: 'Operator Both', area: 'Robot G', line: 'Robot G', initials: 'OPB' },
  { employeeId: 'MGMT001', username: 'management', name: 'Management', email: 'mgmt@wpc.local', role: 'management' as const, roleLabel: 'Management', area: 'All', line: 'All', initials: 'MGT' },
]

const password = await bcrypt.hash('admin123', 10)

for (const user of users) {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ employeeId: user.employeeId }, { username: user.username }] },
  })
  const data = {
    employeeId: user.employeeId,
    username: user.username,
    name: user.name,
    email: user.email,
    role: user.role,
    roleLabel: user.roleLabel,
    area: user.area,
    line: user.line,
    initials: user.initials,
    password,
    status: 'active',
    shiftMode: 'non_shift',
    shiftBase: 1,
  }
  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data })
    console.log(`Updated: ${user.username}`)
  } else {
    await prisma.user.create({ data })
    console.log(`Created: ${user.username}`)
  }
}

console.log('Done. Login: admin / admin123')
await prisma.$disconnect()