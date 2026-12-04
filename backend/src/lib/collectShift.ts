import { shiftNumberFromName, type ShiftNumber } from './allocation.js'
import { jakartaDateKey } from './userShift.js'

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

function sourceShiftAt(now: Date): ShiftNumber {
  const second = jakartaSecondOfDay(now)
  // Shift 1: 07:30:00 inclusive to 20:30:00 exclusive. Shift 2 covers the rest.
  return second >= SHIFT_1_START_SECONDS && second < SHIFT_2_START_SECONDS ? 1 : 2
}

export function resolveCollectTargetShift(
  now: Date,
  shifts: CollectShiftConfig[],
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
  const sourceShift = sourceShiftAt(now)
  if (!activeShifts.has(sourceShift)) {
    return {
      ok: false,
      status: 400,
      message: `Shift ${sourceShift} tidak aktif pada konfigurasi shift.`,
    }
  }

  return {
    ok: true,
    sourceShift,
    targetShift: sourceShift === 1 ? 2 : 1,
    targetDate: jakartaDateKey(now),
  }
}
