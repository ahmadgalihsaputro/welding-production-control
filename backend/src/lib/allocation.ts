export type ShiftNumber = 1 | 2

export interface AllocationShiftInput {
  shift: ShiftNumber
  active: boolean
  workHours?: number | null
  maxOvertimeMinutes?: number | null
  start: string
  end: string
  breakStart: string
  breakEnd: string
}

export interface AllocationLoadInput {
  shift: ShiftNumber
  remainingQty: number
  cycleTime: number | null
}

export interface AllocationInput {
  shifts: AllocationShiftInput[]
  loads: AllocationLoadInput[]
  newQty: number
  newCycleTime: number | null
  requestedShift?: ShiftNumber | null
  tolerance?: number
}

export interface AllocationLoadResult {
  shift: ShiftNumber
  loadMinutes: number
  capacityMinutes: number
  utilization: number
}

export interface AllocationDecision {
  shift: ShiftNumber
  loads: AllocationLoadResult[]
  warnings: string[]
}

export class AllocationConflictError extends Error {
  suggestedShift: ShiftNumber

  constructor(message: string, suggestedShift: ShiftNumber) {
    super(message)
    this.name = 'AllocationConflictError'
    this.suggestedShift = suggestedShift
  }
}

export function shiftNumberFromName(name: string): ShiftNumber | undefined {
  const match = name.trim().match(/^shift\s*([12])$/i)
  return match ? (Number(match[1]) as ShiftNumber) : undefined
}

export function resolveShiftSlots<T extends { name: string }>(
  rows: T[],
): Array<T & { shift: ShiftNumber }> {
  const used = new Set<ShiftNumber>()
  const explicit = rows.map((row) => {
    const shift = shiftNumberFromName(row.name)
    if (!shift || used.has(shift)) return undefined
    used.add(shift)
    return shift
  })
  let cursor = 1
  const takeNext = (): ShiftNumber | undefined => {
    while (cursor <= 2 && used.has(cursor as ShiftNumber)) cursor += 1
    if (cursor > 2) return undefined
    const assigned = cursor as ShiftNumber
    used.add(assigned)
    cursor += 1
    return assigned
  }
  return rows.flatMap((row, index) => {
    const shift = explicit[index] ?? takeNext()
    return shift ? [{ ...row, shift }] : []
  })
}

export function toMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number)
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return 0
  return hours * 60 + minutes
}

function capacityMinutes(shift: AllocationShiftInput): number {
  if (!shift.active) return 0
  const overtime = Math.max(0, shift.maxOvertimeMinutes ?? 0)
  if (shift.workHours && shift.workHours > 0) return shift.workHours * 60 + overtime
  const start = toMinutes(shift.start)
  const end = toMinutes(shift.end)
  const duration = end > start ? end - start : end + 1440 - start
  const breakStart = toMinutes(shift.breakStart)
  const breakEnd = toMinutes(shift.breakEnd)
  const breakDuration =
    breakStart === breakEnd
      ? 0
      : breakEnd > breakStart
        ? breakEnd - breakStart
        : breakEnd + 1440 - breakStart
  return Math.max(0, duration - breakDuration) + overtime
}

function utilization(load: number, capacity: number): number {
  return capacity > 0 ? load / capacity : Number.POSITIVE_INFINITY
}

export function chooseAllocationShift(input: AllocationInput): AllocationDecision {
  const tolerance = input.tolerance ?? 0.15
  const warnings: string[] = []
  const newLoadMinutes =
    input.newCycleTime && input.newCycleTime > 0
      ? (input.newQty * input.newCycleTime) / 60
      : 0
  if (!input.newCycleTime || input.newCycleTime <= 0) {
    warnings.push('cycle time part belum tersedia; beban shift dihitung tanpa permintaan ini.')
  }
  if (input.loads.some((load) => !load.cycleTime || load.cycleTime <= 0)) {
    warnings.push('cycle time sebagian antreian belum tersedia; beban tersebut tidak dihitung.')
  }

  const loads = input.shifts.map((shift) => {
    const existing = input.loads
      .filter((load) => load.shift === shift.shift)
      .reduce((sum, load) => {
        if (!load.cycleTime || load.cycleTime <= 0) return sum
        return sum + (load.remainingQty * load.cycleTime) / 60
      }, 0)
    const loadMinutes = existing + newLoadMinutes
    const capacity = capacityMinutes(shift)
    return {
      shift: shift.shift,
      loadMinutes,
      capacityMinutes: capacity,
      utilization: utilization(loadMinutes, capacity),
    }
  })

  const alternative = (shift: ShiftNumber) =>
    loads.find((load) => load.shift !== shift && load.capacityMinutes > 0)
  const suggested = (shift: ShiftNumber): ShiftNumber => {
    const other = alternative(shift)
    return other?.shift ?? shift
  }

  if (input.requestedShift) {
    const requested = loads.find((load) => load.shift === input.requestedShift)
    if (!requested || !Number.isFinite(requested.utilization)) {
      throw new AllocationConflictError(
        `Shift ${input.requestedShift} tidak tersedia untuk alokasi.`,
        suggested(input.requestedShift),
      )
    }
    if (requested.loadMinutes > requested.capacityMinutes) {
      const other = alternative(input.requestedShift)
      if (other && other.loadMinutes <= other.capacityMinutes) {
        throw new AllocationConflictError(
          `Shift ${input.requestedShift} melebihi kapasitas. Gunakan Shift ${other.shift}.`,
          other.shift,
        )
      }
      throw new AllocationConflictError(
        `Shift ${input.requestedShift} dan shift lain melebihi kapasitas.`,
        suggested(input.requestedShift),
      )
    }
    const other = alternative(input.requestedShift)
    if (
      other &&
      other.loadMinutes <= other.capacityMinutes &&
      requested.utilization > other.utilization * (1 + tolerance)
    ) {
      throw new AllocationConflictError(
        `Beban Shift ${input.requestedShift} jauh lebih berat. Gunakan Shift ${other.shift}.`,
        other.shift,
      )
    }
    return { shift: input.requestedShift, loads, warnings }
  }

  const feasible = loads.filter((load) => load.capacityMinutes > 0 && load.loadMinutes <= load.capacityMinutes)
  const candidates = feasible.length > 0 ? feasible : loads.filter((load) => load.capacityMinutes > 0)
  if (candidates.length === 0) {
    throw new AllocationConflictError('Konfigurasi shift aktif tidak tersedia.', 1)
  }
  if (feasible.length === 0) {
    warnings.push('semua shift melebihi kapasitas; alokasi memilih beban paling ringan.')
  }
  const chosen = candidates.reduce((best, load) =>
    load.utilization < best.utilization ? load : best,
  )
  return { shift: chosen.shift, loads, warnings }
}
