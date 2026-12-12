export interface PlanCalendar {
  workdays: number[]
  holidays: string[]
}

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

function toDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null
  return date
}

function isoWeekday(date: Date): number {
  const day = date.getUTCDay()
  return day === 0 ? 7 : day
}

export function collectDatesInPeriod(calendar: PlanCalendar, periodStart: string, periodEnd: string): string[] {
  const start = toDateOnly(periodStart)
  const end = toDateOnly(periodEnd)
  if (!start || !end) throw new Error('Period dates must be valid YYYY-MM-DD dates.')
  if (start.getTime() > end.getTime()) throw new Error('Period start must not be after period end.')

  const holidays = new Set(calendar.holidays)
  const workdays = new Set(calendar.workdays)
  const dates: string[] = []
  for (let cursor = start.getTime(); cursor <= end.getTime(); cursor += 86_400_000) {
    const date = new Date(cursor)
    const key = date.toISOString().slice(0, 10)
    if (!workdays.has(isoWeekday(date))) continue
    if (holidays.has(key)) continue
    dates.push(key)
  }
  return dates
}

function splitEvenly(total: number, days: number): number[] {
  if (!Number.isInteger(total) || total < 0) throw new Error('Total must be a non-negative integer.')
  if (!Number.isInteger(days) || days < 1) throw new Error('Days must be a positive integer.')
  const base = Math.floor(total / days)
  const remainder = total % days
  return Array.from({ length: days }, (_, index) => base + (index < remainder ? 1 : 0))
}

export function distributeDays(total: number, dates: string[], qtyPerKanban: number): DistributedDay[] {
  if (dates.length === 0) throw new Error('At least one collect date is required.')
  if (!Number.isInteger(qtyPerKanban) || qtyPerKanban < 1) {
    throw new Error('Quantity per kanban must be a positive integer.')
  }
  const quantities = splitEvenly(total, dates.length)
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

export function lineMasterDataStatus(cycleTime: number | null | undefined): MasterDataStatus {
  if (typeof cycleTime !== 'number' || !Number.isFinite(cycleTime) || cycleTime <= 0) {
    return { status: 'MASTER_DATA_MISSING', issues: ['CYCLE_TIME_MISSING'] }
  }
  return { status: 'OK', issues: [] }
}

export function isEligibleAssyPart(part: { line: string; type: string; status: string }): boolean {
  return part.line === 'Robot G' && part.type === 'Assy' && part.status === 'active'
}