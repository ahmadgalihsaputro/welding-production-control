import type { Role } from '@prisma/client'
import jwt from 'jsonwebtoken'
import { TEST_JWT_SECRET } from './testDbGuard.js'
import { createFixtureScope } from './fixtureScope.js'
const { prisma } = await import('../../src/shared/prisma.js')

// Semua data fixture memakai prefix jelas agar mudah dikenali dan dibersihkan
// hanya di database test (guard memastikan target bukan database operasional).
const scope = createFixtureScope('TEST-S2')
export const PREFIX = scope.prefix

export function part(suffix: string) {
  return `${PREFIX}${suffix}`
}

export async function cleanupStage2Data() {
  await prisma.ledgerEntry.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
  await prisma.auditLog.deleteMany({ where: { title: { contains: PREFIX } } })
  await prisma.stockItem.deleteMany({ where: { partNumber: { startsWith: PREFIX } } })
}

export async function cleanupStage2() {
  await cleanupStage2Data()
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } })
}

export async function createStock(partNumber: string, store: number) {
  return prisma.stockItem.create({
    data: {
      partNumber: scope.ownedKey(partNumber),
      description: 'Stage 2 test fixture',
      category: 'Assy',
      store,
      buffer: 0,
      safetyStock: 0,
      maxStore: 0,
      packaging: 1,
      location: 'TEST-LOC',
    },
  })
}

export async function createTestUser(role: Role, label: string) {
  return prisma.user.create({
    data: {
      employeeId: `${PREFIX}${label}`,
      username: `${PREFIX}${label}`,
      name: `Stage2 ${label}`,
      password: 'not-used-in-test',
      role,
      roleLabel: label,
      area: 'Assy',
      line: 'L1',
      status: 'active',
      initials: 'S2',
    },
  })
}

export function tokenFor(userId: string) {
  return jwt.sign({ sub: userId }, TEST_JWT_SECRET, { expiresIn: '10m' })
}

export async function readState(partNumber: string) {
  const stock = await prisma.stockItem.findUnique({ where: { partNumber } })
  const ledger = await prisma.ledgerEntry.findMany({
    where: { partNumber },
    orderBy: { createdAt: 'asc' },
  })
  const audit = await prisma.auditLog.findMany({
    where: { title: `Stock adjustment ${partNumber}` },
    orderBy: { createdAt: 'asc' },
  })
  return { store: stock?.store ?? null, ledger, audit }
}

// Bukti transaksi berjalan di lebih dari satu backend PostgreSQL.
export async function activeBackendCount() {
  const rows = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
    'SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE datname = current_database()',
  )
  return Number(rows[0]?.n ?? 0)
}
