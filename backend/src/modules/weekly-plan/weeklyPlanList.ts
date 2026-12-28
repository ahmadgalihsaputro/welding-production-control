import type { Prisma } from '@prisma/client'
import { jakartaDateKey } from '../../shared/userShift.js'

export function weeklyPlanListWhere(status?: string, search = '', today = new Date()): Prisma.WeeklyProductionPlanWhereInput {
  if (status && !['active', 'draft', 'approved', 'released', 'cancelled', 'history'].includes(status)) {
    throw new Error('Invalid weekly plan status.')
  }
  const release = { OR: [{ releaseKey: { not: null } }, { releasedAt: { not: null } }] }
  const day = new Date(`${jakartaDateKey(today)}T00:00:00.000Z`)
  const history: Prisma.WeeklyProductionPlanWhereInput = {
    status: 'approved',
    OR: [
      { productionEnd: { lt: day } },
      { productionEnd: null, periodEnd: { lt: day } },
    ],
    lines: {
      some: { days: { some: { releaseSlots: { some: { queueItems: { some: { archived: false } } } } } } },
      none: { days: { some: { releaseSlots: { some: { queueItems: { some: {
        archived: false,
        status: { not: 'complete' },
        printStatus: { not: 'printed' },
      } } } } } } },
    },
  }
  const base: Prisma.WeeklyProductionPlanWhereInput =
    status === 'cancelled' || status === 'draft'
      ? { status }
      : status === 'history'
        ? history
      : status === 'released'
        ? { status: 'approved', lines: { some: { days: { some: release } } } }
        : status === 'approved'
          ? { status: 'approved', lines: { none: { days: { some: release } } } }
          : { status: { not: 'cancelled' }, NOT: history }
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
