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

function parseMinute(
  value: string | null | undefined,
  { endOfDay = false }: { endOfDay?: boolean } = {},
): number | null {
  if (!value) return null
  const match = value.trim().match(/^(\d{1,2}):(\d{1,2})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (minutes > 59) return null
  if (hours > 24 || (hours === 24 && (!endOfDay || minutes !== 0))) return null
  return toMinutes(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`)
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
  // 24:00 is valid only as the exclusive end-of-day boundary.
  const end = parseMinute(shift.end, { endOfDay: true })
  const breakStart = parseMinute(shift.breakStart)
  const breakEnd = parseMinute(shift.breakEnd)
  if (start === null || end === null) return false
  if ((shift.breakStart || shift.breakEnd) && (breakStart === null || breakEnd === null)) return false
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
