import {
  DEFAULT_PRODUCTION_CALENDAR,
  nextProductionDateKey,
  shiftDateKey,
  type ProductionCalendar,
} from './productionCalendar.js'
import { jakartaDateKey } from './userShift.js'

export type ShiftNumber = 1 | 2

export function shiftNumberFromName(name: string): ShiftNumber | undefined {
  const match = name.trim().match(/^shift\s*([12])$/i)
  return match ? (Number(match[1]) as ShiftNumber) : undefined
}

export interface CollectShiftConfig {
  name: string
  active: boolean
  start: string
  end: string
  breakStart?: string | null
  breakEnd?: string | null
  maxOvertimeMinutes?: number | null
}

export type CollectTargetShiftResult =
  | { ok: true; sourceShift: ShiftNumber; targetShift: ShiftNumber; targetDate: string }
  | { ok: false; status: 400; message: string }

/** Fixed Jakarta work windows. Shift config only gates whether the shift is active. */
const SHIFT_1_START_SECONDS = 7 * 3600 + 30 * 60
const SHIFT_2_START_SECONDS = 20 * 3600 + 30 * 60

export const OFFICIAL_SHIFT_WINDOWS: Record<ShiftNumber, { start: string; end: string }> = {
  1: { start: '07:30', end: '20:29' },
  2: { start: '20:30', end: '07:29' },
}

const jakartaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function jakartaSecondOfDay(now: Date): number {
  const parts = jakartaClock.formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return Number(values.hour) * 3600 + Number(values.minute) * 60 + Number(values.second)
}

/**
 * Shift from the server clock in Asia/Jakarta.
 * Shift 1: 07:30:00 inclusive to 20:30:00 exclusive. Shift 2 covers the rest.
 */
export function shiftForJakartaClock(now: Date): ShiftNumber {
  const second = jakartaSecondOfDay(now)
  return second >= SHIFT_1_START_SECONDS && second < SHIFT_2_START_SECONDS ? 1 : 2
}

export function resolveCollectTargetShift(
  now: Date,
  shifts: CollectShiftConfig[],
  calendar: ProductionCalendar = DEFAULT_PRODUCTION_CALENDAR,
): CollectTargetShiftResult {
  const activeShifts = new Set(
    shifts.flatMap((shift) => {
      if (!shift.active) return []
      const shiftNumber = shiftNumberFromName(shift.name)
      return shiftNumber ? [shiftNumber] : []
    }),
  )

  if (activeShifts.size === 0) {
    return {
      ok: false,
      status: 400,
      message: 'Tidak ada konfigurasi shift aktif yang dapat dipetakan ke Shift 1 atau Shift 2.',
    }
  }

  // The server clock is the only source. Login assignment and browser time never override it.
  const sourceShift = shiftForJakartaClock(now)
  if (!activeShifts.has(sourceShift)) {
    return {
      ok: false,
      status: 400,
      message: `Shift ${sourceShift} tidak aktif pada konfigurasi shift.`,
    }
  }

  const targetShift: ShiftNumber = sourceShift === 1 ? 2 : 1
  // The active flag gates the shift that is currently scanning. The target
  // shift may be inactive today; the queue still belongs to its next window.

  const scanDateKey = jakartaDateKey(now)
  // Shift 2 after midnight still belongs to the session that started the
  // previous calendar day. Shift 1 targets the same production date.
  const sessionStartKey =
    sourceShift === 2 && jakartaSecondOfDay(now) < SHIFT_1_START_SECONDS
      ? shiftDateKey(scanDateKey, -1)
      : scanDateKey
  const targetDate =
    sourceShift === 1 ? scanDateKey : nextProductionDateKey(sessionStartKey, calendar)

  return { ok: true, sourceShift, targetShift, targetDate }
}
