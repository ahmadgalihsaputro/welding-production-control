import type { Prisma, PrismaClient } from '@prisma/client'

export interface ProductionCalendar {
  /** ISO weekdays that run production: 1 = Monday ... 7 = Sunday. */
  workdays: number[]
  /** YYYY-MM-DD dates excluded unless explicitly overridden. */
  holidays: string[]
  /** Collective leave candidates for admin confirmation. */
  collectiveLeave?: string[]
  /** Working overrides: dates that are working days even if normally non-working. */
  workingOverrides?: string[]
}

export interface ProductionCalendarSource extends ProductionCalendar {
  /** Source tracking for admin UI. */
  source: 'default' | 'configured'
  configuredAt?: string
}

export const DEFAULT_PRODUCTION_CALENDAR: ProductionCalendar = {
  workdays: [1, 2, 3, 4, 5],
  holidays: [],
}

export const SHIFT_HANDOVER_KEY = 'shift-handover'
export const PRODUCTION_CALENDAR_KEY = 'production-calendar'

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function parseProductionCalendar(
  value: unknown,
  options?: { includeSource?: boolean }
): ProductionCalendarSource {
  const record = readRecord(value)
  if (!record) {
    return {
      ...DEFAULT_PRODUCTION_CALENDAR,
      source: 'default',
    }
  }
  const workdays = Array.isArray(record.workdays)
    ? [...new Set(record.workdays.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
    : DEFAULT_PRODUCTION_CALENDAR.workdays
  const holidays = Array.isArray(record.holidays)
    ? record.holidays.filter(isCalendarDate)
    : []
  const collectiveLeave = Array.isArray(record.collectiveLeave)
    ? record.collectiveLeave.filter(isCalendarDate)
    : undefined
  const workingOverrides = Array.isArray(record.workingOverrides)
    ? record.workingOverrides.filter(isCalendarDate)
    : undefined
  const configured = Array.isArray(record.workdays) && workdays.length > 0 &&
    workdays.length === new Set(record.workdays).size &&
    Array.isArray(record.holidays) && record.holidays.every(isCalendarDate) &&
    (record.workingOverrides === undefined ||
      (Array.isArray(record.workingOverrides) && record.workingOverrides.every(isCalendarDate)))

  return {
    workdays: workdays.length > 0 ? workdays : DEFAULT_PRODUCTION_CALENDAR.workdays,
    holidays,
    collectiveLeave,
    workingOverrides,
    source: configured ? 'configured' : 'default',
    configuredAt: typeof record.configuredAt === 'string' ? record.configuredAt : undefined,
  }
}

export async function loadProductionCalendar(
  client?: Pick<PrismaClient, 'appSetting'> | Prisma.TransactionClient,
): Promise<ProductionCalendarSource> {
  const source = client ?? (await import('./prisma.js')).prisma
  const row = await source.appSetting.findUnique({ where: { key: PRODUCTION_CALENDAR_KEY } })
  return parseProductionCalendar(row?.value, { includeSource: true })
}

export function parseShiftHandoverEnabled(value: unknown): boolean {
  if (value === true) return true
  const record = readRecord(value)
  return record?.enabled === true
}

export async function isShiftHandoverEnabled(): Promise<boolean> {
  const { prisma } = await import('./prisma.js')
  const row = await prisma.appSetting.findUnique({ where: { key: SHIFT_HANDOVER_KEY } })
  return parseShiftHandoverEnabled(row?.value)
}

export function isoWeekday(dateKey: string): number {
  const day = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay()
  return ((day + 6) % 7) + 1
}

export function isWorkingDate(dateKey: string, calendar: ProductionCalendar): boolean {
  if (calendar.workingOverrides?.includes(dateKey)) return true
  if (calendar.holidays.includes(dateKey)) return false
  return calendar.workdays.includes(isoWeekday(dateKey))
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
