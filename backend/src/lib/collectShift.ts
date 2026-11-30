import { shiftNumberFromName, toMinutes, type ShiftNumber } from './allocation.js'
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

const jakartaTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function parseMinute(value: string | null | undefined): number | null {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null
  const [hours, minutes] = value.split(':').map(Number)
  if (hours > 23 || minutes > 59) return null
  return toMinutes(value)
}

function jakartaMinute(now: Date): number {
  const parts = jakartaTime.formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return Number(values.hour) * 60 + Number(values.minute)
}

function overtimeMinutes(shift: CollectShiftConfig): number {
  return Number.isFinite(shift.maxOvertimeMinutes) ? Math.max(0, shift.maxOvertimeMinutes ?? 0) : 0
}

function inWindow(minute: number, shift: CollectShiftConfig): boolean {
  const start = parseMinute(shift.start)
  const end = parseMinute(shift.end)
  if (start === null || end === null) return false
  const duration = end > start ? end - start : end + 1440 - start
  const length = duration + overtimeMinutes(shift)
  const offset = (minute - start + 1440) % 1440
  // Break stays inside the configured span; approved overtime extends the end.
  return length >= 1440 || offset < length
}

function shiftLabel(shift: CollectShiftConfig): string {
  const overtime = overtimeMinutes(shift)
  const overtimeLabel = overtime > 0 ? ` + lembur ${overtime}m` : ''
  const hasBreak = parseMinute(shift.breakStart) !== null && parseMinute(shift.breakEnd) !== null
  const breakLabel = hasBreak ? ` istirahat ${shift.breakStart}-${shift.breakEnd}` : ''
  return `Shift ${shiftNumberFromName(shift.name)} ${shift.start}-${shift.end}${overtimeLabel}${breakLabel}`
}

function nextDateKey(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function resolveCollectTargetShift(
  now: Date,
  shifts: CollectShiftConfig[],
): CollectTargetShiftResult {
  const candidates = shifts.flatMap((shift) => {
    if (!shift.active) return []
    const shiftNumber = shiftNumberFromName(shift.name)
    return shiftNumber ? [{ shift, shiftNumber }] : []
  })
  const activeHours = candidates.map(({ shift }) => shiftLabel(shift)).join(', ')

  if (candidates.length === 0) {
    return {
      ok: false,
      status: 400,
      message: 'Tidak ada konfigurasi shift aktif yang dapat dipetakan ke Shift 1 atau Shift 2.',
    }
  }

  const minute = jakartaMinute(now)
  const matched = candidates.filter(({ shift }) => inWindow(minute, shift))
  if (matched.length === 0) {
    return {
      ok: false,
      status: 400,
      message: `Scan di luar window shift aktif. Jam aktif: ${activeHours}.`,
    }
  }
  if (matched.length > 1) {
    return {
      ok: false,
      status: 400,
      message: `Waktu scan cocok dengan lebih dari satu shift aktif (konfigurasi shift ambigu). Jam aktif: ${activeHours}.`,
    }
  }

  const sourceShift = matched[0].shiftNumber
  const scanDate = jakartaDateKey(now)
  return sourceShift === 1
    ? { ok: true, sourceShift, targetShift: 2, targetDate: scanDate }
    : { ok: true, sourceShift, targetShift: 1, targetDate: nextDateKey(scanDate) }
}
