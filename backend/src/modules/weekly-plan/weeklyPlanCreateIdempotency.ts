import { createHash } from 'node:crypto'
import type { WeeklyPlanCreateInput } from './weeklyPlan.js'

export function weeklyPlanCreateFingerprint(input: WeeklyPlanCreateInput): string {
  const lines = input.lines.map((line) => ({
    partNumber: line.partNumber.trim(),
    demand: 'days' in line
      ? { days: [...line.days]
          .map((day) => ({ collectDate: day.collectDate, customerCollectQty: day.customerCollectQty }))
          .sort((a, b) => a.collectDate.localeCompare(b.collectDate)) }
      : { customerCollectQty: line.customerCollectQty },
  })).sort((a, b) => a.partNumber.localeCompare(b.partNumber))
  return createHash('sha256').update(JSON.stringify({
    planNumber: input.planNumber?.trim() || null,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    notes: input.notes?.trim() || null,
    lines,
  })).digest('hex')
}
