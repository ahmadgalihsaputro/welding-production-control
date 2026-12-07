import { prisma } from './prisma.js'

export interface ProductionCalendar {
  /** ISO weekdays that run production: 1 = Monday ... 7 = Sunday. */
  workdays: number[]
  /** YYYY-MM-DD dates that never run production. */
  holidays: string[]
}

export const DEFAULT_PRODUCTION_CALENDAR: ProductionCalendar = {
  workdays: [1, 2, 3, 4, 5, 6],
  holidays: [],
}

export const SHIFT_HANDOVER_KEY = 'shift-handover'
export const PRODUCTION_CALENDAR_KEY = 'production-calendar'

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function parseProductionCalendar(value: unknown): ProductionCalendar {
  const record = readRecord(value)
  if (!record) return DEFAULT_PRODUCTION_CALENDAR
  const workdays = Array.isArray(record.workdays)
    ? [...new Set(record.workdays.filter((day): day is number => Number.isInteger(day) && day >= 1 && day <= 7))].sort()
    : DEFAULT_PRODUCTION_CALENDAR.workdays
  const holidays = Array.isArray(record.holidays)
    ? record.holidays.filter(
        (date): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date),
      )
    : []
  return {
    workdays: workdays.length > 0 ? workdays : DEFAULT_PRODUCTION_CALENDAR.workdays,
    holidays,
  }
}

export async function loadProductionCalendar(): Promise<ProductionCalendar> {
  const row = await prisma.appSetting.findUnique({ where: { key: PRODUCTION_CALENDAR_KEY } })
  return parseProductionCalendar(row?.value)
}

export function parseShiftHandoverEnabled(value: unknown): boolean {
  if (value === true) return true
  const record = readRecord(value)
  return record?.enabled === true
}

export async function isShiftHandoverEnabled(): Promise<boolean> {
  const row = await prisma.appSetting.findUnique({ where: { key: SHIFT_HANDOVER_KEY } })
  return parseShiftHandoverEnabled(row?.value)
}

export function isoWeekday(dateKey: string): number {
  const day = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()
  return ((day + 6) % 7) + 1
}

export function isWorkingDate(dateKey: string, calendar: ProductionCalendar): boolean {
  return calendar.workdays.includes(isoWeekday(dateKey)) && !calendar.holidays.includes(dateKey)
}

export function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * Advance past non-working days. A 367-day guard prevents an empty calendar
 * (every day a holiday) from looping forever.
 */
export function nextProductionDateKey(dateKey: string, calendar: ProductionCalendar): string {
  let candidate = shiftDateKey(dateKey, 1)
  for (let step = 0; step < 367; step += 1) {
    if (isWorkingDate(candidate, calendar)) return candidate
    candidate = shiftDateKey(candidate, 1)
  }
  return candidate
}
