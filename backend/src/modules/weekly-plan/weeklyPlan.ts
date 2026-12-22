import { z } from 'zod'
import { isWorkingDate, type ProductionCalendar } from '../../shared/productionCalendar.js'

export type PlanCalendar = ProductionCalendar

export interface DistributedDay {
  collectDate: string
  customerCollectQty: number
  plannedKanban: number
  partialPcs: number
  cumulativeQty: number
}

export interface MasterDataStatus {
  status: 'OK' | 'MASTER_DATA_MISSING'
  issues: string[]
}

export function toDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null
  return date
}

/**
 * Customer collect dates inside the period that are working days and not holidays.
 * Throws on invalid dates or a reversed period so the caller never stores bad data.
 */
export function collectDatesInPeriod(calendar: PlanCalendar, periodStart: string, periodEnd: string): string[] {
  const start = toDateOnly(periodStart)
  const end = toDateOnly(periodEnd)
  if (!start || !end) throw new Error('Period dates must be valid YYYY-MM-DD dates.')
  if (start.getTime() > end.getTime()) throw new Error('Period start must not be after period end.')

  const dates: string[] = []
  for (let cursor = start.getTime(); cursor <= end.getTime(); cursor += 86_400_000) {
    const date = new Date(cursor)
    const key = date.toISOString().slice(0, 10)
    if (isWorkingDate(key, calendar)) dates.push(key)
  }
  return dates
}

export function editCollectDates(
  calendar: PlanCalendar,
  periodStart: string,
  periodEnd: string,
  savedStart: string,
  savedEnd: string,
  savedDates: string[],
): string[] {
  const currentDates = collectDatesInPeriod(calendar, periodStart, periodEnd)
  if (periodStart !== savedStart || periodEnd !== savedEnd || savedDates.length === 0) return currentDates
  const historicalDates = [...new Set(savedDates)].sort()
  if (historicalDates.some((date) => !toDateOnly(date) || date < periodStart || date > periodEnd)) {
    throw new Error('Saved collect dates are outside the plan period.')
  }
  return historicalDates
}

/**
 * Split an integer total across days. The remainder goes to the earliest dates,
 * one piece per day, so the sum always equals the total.
 */
export function splitEvenly(total: number, days: number): number[] {
  if (!Number.isInteger(total) || total < 0) throw new Error('Total must be a non-negative integer.')
  if (!Number.isInteger(days) || days < 1) throw new Error('Days must be a positive integer.')
  const base = Math.floor(total / days)
  const remainder = total % days
  return Array.from({ length: days }, (_, index) => base + (index < remainder ? 1 : 0))
}

export function distributionTotal(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0)
}

/**
 * Daily customer collect demand. Kanban counts come from the packaging quantity;
 * this is customer demand, not production shift allocation.
 */
export function distributeDays(total: number, dates: string[], qtyPerKanban: number): DistributedDay[] {
  if (dates.length === 0) throw new Error('At least one collect date is required.')
  if (!Number.isInteger(qtyPerKanban) || qtyPerKanban < 1) {
    throw new Error('Quantity per kanban must be a positive integer.')
  }
  const boxes = splitEvenly(Math.floor(total / qtyPerKanban), dates.length)
  const quantities = boxes.map((count) => count * qtyPerKanban)
  const remainder = total % qtyPerKanban
  if (remainder > 0) {
    const leastLoaded = boxes.indexOf(Math.min(...boxes))
    quantities[leastLoaded] += remainder
  }
  let cumulative = 0
  return dates.map((date, index) => {
    const customerCollectQty = quantities[index]
    cumulative += customerCollectQty
    return {
      collectDate: date,
      customerCollectQty,
      plannedKanban: Math.floor(customerCollectQty / qtyPerKanban),
      partialPcs: customerCollectQty % qtyPerKanban,
      cumulativeQty: cumulative,
    }
  })
}

export function mapDailyCollectQuantities(
  days: { collectDate: string; customerCollectQty: number }[],
  dates: string[],
  qtyPerKanban: number,
): { customerCollectQty: number; distributedDays: DistributedDay[] } {
  if (days.length !== dates.length || dates.some((date) => !days.some((day) => day.collectDate === date))) {
    throw new Error('Daily quantities must include every collect date exactly once.')
  }
  if (!Number.isInteger(qtyPerKanban) || qtyPerKanban < 1) {
    throw new Error('Quantity per kanban must be a positive integer.')
  }

  const quantities = new Map(days.map((day) => [day.collectDate, day.customerCollectQty]))
  let cumulativeQty = 0
  const distributedDays = dates.map((collectDate) => {
    const customerCollectQty = quantities.get(collectDate)
    if (typeof customerCollectQty !== 'number' || !Number.isInteger(customerCollectQty) || customerCollectQty < 0) {
      throw new Error('Daily quantities must be non-negative integers.')
    }
    cumulativeQty += customerCollectQty
    return {
      collectDate,
      customerCollectQty,
      plannedKanban: Math.floor(customerCollectQty / qtyPerKanban),
      partialPcs: customerCollectQty % qtyPerKanban,
      cumulativeQty,
    }
  })

  return {
    customerCollectQty: cumulativeQty,
    distributedDays,
  }
}

export function hasPersistedAllocationData(
  days: { allocationStatus: string | null; releaseKey: string | null; releasedAt: Date | null }[],
): boolean {
  return days.some((day) => day.allocationStatus !== null || day.releaseKey !== null || day.releasedAt !== null)
}

export function lineMasterDataStatus(cycleTime: number | null | undefined): MasterDataStatus {
  if (typeof cycleTime !== 'number' || !Number.isFinite(cycleTime) || cycleTime <= 0) {
    return { status: 'MASTER_DATA_MISSING', issues: ['CYCLE_TIME_MISSING'] }
  }
  return { status: 'OK', issues: [] }
}

export function isEligibleAssyPart(part: { line: string; type: string; status: string }): boolean {
  return part.line === 'Robot G' && part.type === 'Assy' && part.status === 'active'
}

export function isEligibleWeeklyPlanPart(
  part: {
    line: string
    type: string
    process: string
    status: string
    placeholder: boolean
    packaging: number | null
  },
  workAreas: { line: string; type: string; process: string }[],
): boolean {
  return part.type === 'Assy'
    && part.status === 'active'
    && !part.placeholder
    && typeof part.packaging === 'number'
    && Number.isInteger(part.packaging)
    && part.packaging > 0
    && workAreas.some((area) =>
      area.line === part.line && area.type === part.type && area.process === part.process)
}

const dateOnly = z.string().refine((value) => toDateOnly(value) !== null, {
  message: 'Must be a valid YYYY-MM-DD date.',
})

const legacyWeeklyPlanLineSchema = z.object({
  partNumber: z.string().trim().min(1),
  customerCollectQty: z.number().int().positive(),
}).strict()

const dailyWeeklyPlanLineSchema = z.object({
  partNumber: z.string().trim().min(1),
  days: z.array(z.object({
    collectDate: dateOnly,
    customerCollectQty: z.number().int().nonnegative(),
  }).strict()).min(1),
}).strict().superRefine((line, ctx) => {
  const seenDates = new Set<string>()
  line.days.forEach((day, index) => {
    if (seenDates.has(day.collectDate)) {
      ctx.addIssue({ code: 'custom', path: ['days', index, 'collectDate'], message: 'Duplicate collect date.' })
    }
    seenDates.add(day.collectDate)
  })
})

export const weeklyPlanLineSchema = z.union([legacyWeeklyPlanLineSchema, dailyWeeklyPlanLineSchema])

export const weeklyPlanCreateSchema = z
  .object({
    planNumber: z.string().trim().min(1).max(60).optional(),
    periodStart: dateOnly,
    periodEnd: dateOnly,
    workingDays: z.number().int().positive().optional(),
    notes: z.string().trim().max(500).nullish(),
    lines: z.array(weeklyPlanLineSchema).min(1),
  })
  .superRefine((value, ctx) => {
    const start = toDateOnly(value.periodStart)
    const end = toDateOnly(value.periodEnd)
    if (start && end && start.getTime() > end.getTime()) {
      ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'periodEnd must not be before periodStart.' })
    }
    const seen = new Set<string>()
    let totalDemand = 0
    value.lines.forEach((line, index) => {
      if (seen.has(line.partNumber)) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'partNumber'],
          message: 'Duplicate part number.',
        })
      }
      seen.add(line.partNumber)
      totalDemand += 'days' in line
        ? line.days.reduce((sum, day) => sum + day.customerCollectQty, 0)
        : line.customerCollectQty
    })
    if (totalDemand <= 0) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Plan must include positive customer collect demand.' })
    }
  })

export const weeklyPlanPatchSchema = z.intersection(
  weeklyPlanCreateSchema,
  z.object({ revision: z.number().int().positive() }),
)

export type WeeklyPlanCreateInput = z.infer<typeof weeklyPlanCreateSchema>
export type WeeklyPlanPatchInput = z.infer<typeof weeklyPlanPatchSchema>

export const weeklyPlanCancelSchema = z.object({
  reason: z.string().trim().min(10).max(500).optional(),
})
