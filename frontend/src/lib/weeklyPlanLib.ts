export interface PlanCalendar {
  workdays: number[]
  holidays: string[]
  workingOverrides?: string[]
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
  const workingOverrides = new Set(calendar.workingOverrides ?? [])
  const dates: string[] = []
  for (let cursor = start.getTime(); cursor <= end.getTime(); cursor += 86_400_000) {
    const date = new Date(cursor)
    const key = date.toISOString().slice(0, 10)
    if (workingOverrides.has(key) || (workdays.has(isoWeekday(date)) && !holidays.has(key))) dates.push(key)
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

export function restoreDistributedDays(
  savedDays: { collectDate: string; customerCollectQty: number }[],
  totalQty: number,
  dates: string[],
  qtyPerKanban: number,
): DistributedDay[] {
  if (dates.length === 0) return []
  if (savedDays.length === 0) return distributeDays(totalQty, dates, qtyPerKanban)
  if (!Number.isInteger(qtyPerKanban) || qtyPerKanban < 1) {
    throw new Error('Quantity per kanban must be a positive integer.')
  }

  const quantities = new Map(savedDays.map((day) => [day.collectDate, day.customerCollectQty]))
  let cumulativeQty = 0
  return dates.map((collectDate) => {
    const customerCollectQty = quantities.get(collectDate) ?? 0
    cumulativeQty += customerCollectQty
    return {
      collectDate,
      customerCollectQty,
      plannedKanban: Math.floor(customerCollectQty / qtyPerKanban),
      partialPcs: customerCollectQty % qtyPerKanban,
      cumulativeQty,
    }
  })
}

export function reconcileDistributedDays(
  previousDays: DistributedDay[],
  nextDates: string[],
  qtyPerKanban: number,
): { distributedDays: DistributedDay[]; removedDays: DistributedDay[] } {
  const previousByDate = new Map(previousDays.map((day) => [day.collectDate, day.customerCollectQty]))
  const nextDateSet = new Set(nextDates)
  if (nextDates.length === 0) {
    return {
      distributedDays: [],
      removedDays: previousDays.filter((day) => day.customerCollectQty > 0),
    }
  }
  return {
    distributedDays: restoreDistributedDays(
      nextDates.map((collectDate) => ({
        collectDate,
        customerCollectQty: previousByDate.get(collectDate) ?? 0,
      })),
      0,
      nextDates,
      qtyPerKanban,
    ),
    removedDays: previousDays.filter((day) => !nextDateSet.has(day.collectDate) && day.customerCollectQty > 0),
  }
}

export function reconcileWeeklyPlanLines<T extends {
  partNumber: string
  packaging: number | null
  distributedDays: DistributedDay[]
}>(
  lines: T[],
  previouslyRemoved: { partNumber: string; days: DistributedDay[] }[],
  nextDates: string[],
): { lines: T[]; removedByPart: { partNumber: string; days: DistributedDay[] }[] } {
  if (nextDates.length === 0) return { lines, removedByPart: previouslyRemoved }
  const removedByPart = new Map<string, DistributedDay[]>()
  for (const entry of previouslyRemoved) {
    removedByPart.set(entry.partNumber, [
      ...(removedByPart.get(entry.partNumber) ?? []),
      ...entry.days,
    ])
  }

  const nextLines = lines.map((line) => {
    const previousDays = [
      ...line.distributedDays,
      ...(removedByPart.get(line.partNumber) ?? []),
    ]
    const result = line.packaging
      ? reconcileDistributedDays(previousDays, nextDates, line.packaging)
      : { distributedDays: [] as DistributedDay[], removedDays: previousDays.filter((day) => day.customerCollectQty > 0) }
    if (result.removedDays.length > 0) removedByPart.set(line.partNumber, result.removedDays)
    else removedByPart.delete(line.partNumber)
    return { ...line, distributedDays: result.distributedDays }
  })

  return {
    lines: nextLines,
    removedByPart: [...removedByPart.entries()].flatMap(([partNumber, days]) =>
      days.length > 0 ? [{ partNumber, days }] : []),
  }
}

export function restoreLinesForPeriodRollback<T extends {
  partNumber: string
  packaging: number | null
  weeklyTotalQty: string
  distributedDays: DistributedDay[]
}>(
  lines: T[],
  removedByPart: { partNumber: string; days: DistributedDay[] }[],
  dates: string[],
) {
  const restored = reconcileWeeklyPlanLines(lines, removedByPart, dates)
  return {
    ...restored,
    lines: restored.lines.map((line) => ({
      ...line,
      weeklyTotalQty: line.weeklyTotalQty === '' ? '' : String(
        line.distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0),
      ),
    })),
  }
}

export function toDailyPlanLines(
  lines: { partNumber: string; distributedDays: DistributedDay[] }[],
  dates: string[],
): { partNumber: string; days: { collectDate: string; customerCollectQty: number }[] }[] {
  return lines.map((line) => {
    const quantities = new Map(line.distributedDays.map((day) => [day.collectDate, day.customerCollectQty]))
    if (dates.some((date) => !quantities.has(date))) {
      throw new Error('Each line must include every collect date.')
    }
    return {
      partNumber: line.partNumber,
      days: dates.map((collectDate) => ({
        collectDate,
        customerCollectQty: quantities.get(collectDate)!,
      })),
    }
  })
}

export function hasCompleteWeeklyTotals(lines: { weeklyTotalQty: string }[]): boolean {
  return lines.every((line) => /^\d+$/.test(line.weeklyTotalQty))
}

export function hasWeeklyQuantityChanged(previous: string, next: string): boolean {
  if (previous === '' || next === '') return previous !== next
  if (/^\d+$/.test(previous) && /^\d+$/.test(next)) {
    return BigInt(previous) !== BigInt(next)
  }
  return previous !== next
}

export function weeklyQtyFromSavedDays(
  days: { collectDate: string; customerCollectQty: number }[],
  legacyTotal: number,
): number {
  return days.length > 0
    ? days.reduce((sum, day) => sum + day.customerCollectQty, 0)
    : legacyTotal
}

export async function runSaveAfterQtyLossConfirmation(
  removedByPart: { partNumber: string; days: DistributedDay[] }[],
  confirm: (message: string) => Promise<boolean>,
  save: () => Promise<void>,
): Promise<boolean> {
  const removedDays = removedByPart.flatMap((entry) =>
    entry.days.map((day) => ({ partNumber: entry.partNumber, ...day })))
  if (removedDays.length > 0) {
    const message = removedDays.map((day) =>
      `${day.partNumber}: ${day.collectDate} — ${day.customerCollectQty} pcs`).join('\n')
    if (!await confirm(message)) return false
  }
  await save()
  return true
}

export async function runRemoveLineAfterQtyLossConfirmation(
  line: { partNumber: string; distributedDays: DistributedDay[] },
  removedByPart: { partNumber: string; days: DistributedDay[] }[],
  confirm: (message: string) => Promise<boolean>,
  remove: () => void,
  savedDays: { collectDate: string; customerCollectQty: number }[] = [],
): Promise<boolean> {
  const daysByDate = new Map([
    ...line.distributedDays,
    ...(removedByPart.find((entry) => entry.partNumber === line.partNumber)?.days ?? []),
  ].map((day) => [day.collectDate, day.customerCollectQty] as const))
  for (const day of savedDays) {
    daysByDate.set(day.collectDate, Math.max(daysByDate.get(day.collectDate) ?? 0, day.customerCollectQty))
  }
  const days = [...daysByDate].filter(([, qty]) => qty > 0)
  if (days.length > 0) {
    const message = `Menghapus PN ${line.partNumber} akan menghapus Qty Collect historis berikut:\n${days
      .map(([date, qty]) => `${line.partNumber}: ${date} — ${qty} pcs`).join('\n')}`
    if (!await confirm(message)) return false
  }
  remove()
  return true
}

export async function runOnce<T>(
  inFlight: { current: boolean },
  operation: () => Promise<T>,
): Promise<T | undefined> {
  return runOneShotPreview(false, inFlight, () => undefined, operation) ?? undefined
}

export function runOneShotPreview<T>(
  allowPartialBoxes: boolean,
  inFlight: { current: boolean },
  consume: () => void,
  request: (allowPartialBoxes: boolean) => Promise<T>,
): Promise<T> | null {
  if (inFlight.current) return null
  inFlight.current = true
  consume()
  return Promise.resolve()
    .then(() => request(allowPartialBoxes))
    .finally(() => {
      inFlight.current = false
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
