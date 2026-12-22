import type { Prisma } from '@prisma/client'

export function weeklyPlanListWhere(status?: string, search = ''): Prisma.WeeklyProductionPlanWhereInput {
  if (status && !['active', 'draft', 'approved', 'released', 'cancelled'].includes(status)) {
    throw new Error('Invalid weekly plan status.')
  }
  const release = { OR: [{ releaseKey: { not: null } }, { releasedAt: { not: null } }] }
  const base: Prisma.WeeklyProductionPlanWhereInput =
    status === 'cancelled' || status === 'draft'
      ? { status }
      : status === 'released'
        ? { status: 'approved', lines: { some: { days: { some: release } } } }
        : status === 'approved'
          ? { status: 'approved', lines: { none: { days: { some: release } } } }
          : { status: { not: 'cancelled' } }
  const needle = search.trim()
  if (!needle) return base
  return {
    AND: [
      base,
      { OR: [
        { planNumber: { contains: needle, mode: 'insensitive' } },
        { notes: { contains: needle, mode: 'insensitive' } },
        { lines: { some: { partNumber: { contains: needle, mode: 'insensitive' } } } },
        { lines: { some: { model: { contains: needle, mode: 'insensitive' } } } },
      ] },
    ],
  }
}
