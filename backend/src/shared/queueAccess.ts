import { shiftForJakartaClock } from './collectShift.js'
import { shiftDateKey } from './productionCalendar.js'
import { jakartaDateKey } from './userShift.js'

export interface AreaKey {
  line: string
  type: string
  partNumbers: string[]
}

export interface PartSkillKey {
  line: string
  type: string
  partNumber: string
}

export interface WorkAreaKey {
  line: string
  type: string
  process: string
}

export interface QueueAccessItem {
  line: string | null
  type: string
  process?: string | null
  partNumber: string
  targetShift?: number | null
  productionDate?: Date | string | null
  planStatus?: string | null
  archived?: boolean
  status?: string
}

export type AuthorizationResult = { ok: true } | { ok: false; status: number; message: string }
export type QueueScheduleState = 'scheduled' | 'active' | 'past' | 'invalid' | null

export interface QueueAccessContext {
  effectiveShift?: 1 | 2 | null
  partSkills?: PartSkillKey[]
  workAreas?: WorkAreaKey[]
  now?: Date
}

const denied = (message: string): AuthorizationResult => ({ ok: false, status: 403, message })

export function isRobotGPlannedQueueItem(item: QueueAccessItem): boolean {
  return item.type === 'Assy' && item.line === 'Robot G' && item.planStatus === 'planned'
}

function dateKey(value: Date | string | null | undefined): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null
}

function jakartaSeconds(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return Number(values.hour) * 3600 + Number(values.minute) * 60 + Number(values.second)
}

export function robotGQueueScheduleState(
  item: QueueAccessItem,
  now = new Date(),
): QueueScheduleState {
  if (!isRobotGPlannedQueueItem(item)) return null
  const productionDate = dateKey(item.productionDate)
  if (!productionDate || (item.targetShift !== 1 && item.targetShift !== 2)) return 'invalid'

  const today = jakartaDateKey(now)
  const currentShift = shiftForJakartaClock(now)
  const currentProductionDate =
    currentShift === 2 && jakartaSeconds(now) < 7 * 3600 + 30 * 60
      ? shiftDateKey(today, -1)
      : today

  if (productionDate > currentProductionDate) return 'scheduled'
  if (productionDate < currentProductionDate) return 'past'
  if (item.targetShift === currentShift) return 'active'
  return item.targetShift === 2 ? 'scheduled' : 'past'
}

export function authorizeQueueExecution(
  role: string,
  item: QueueAccessItem,
  effectiveShift: 1 | 2 | null,
  partSkills: PartSkillKey[] = [],
  now = new Date(),
  workAreas: WorkAreaKey[] = [],
): AuthorizationResult {
  if (!isRobotGPlannedQueueItem(item)) return { ok: true }
  const scheduleState = robotGQueueScheduleState(item, now)
  if (scheduleState !== 'active') {
    const message = scheduleState === 'scheduled'
      ? 'Jadwal produksi belum aktif.'
      : scheduleState === 'past'
        ? 'Jadwal produksi sudah lewat.'
        : 'Jadwal produksi tidak valid. Hubungi Admin.'
    return denied(message)
  }
  if (role === 'admin') return { ok: true }
  if (role !== 'leader' && role !== 'operator_assy' && role !== 'operator_both') {
    return denied('Role ini tidak memiliki izin untuk menjalankan jadwal Robot G.')
  }
  if (effectiveShift !== item.targetShift) {
    if (effectiveShift !== 1 && effectiveShift !== 2) {
      return denied('Shift akun belum dapat ditentukan. Hubungi Admin untuk memperbaiki konfigurasi shift.')
    }
    return denied(`Khusus operator Shift ${item.targetShift}.`)
  }
  if (
    role !== 'leader' &&
    !partSkills.some((skill) =>
      skill.line === item.line && skill.type === item.type && skill.partNumber === item.partNumber,
    )
  ) {
    return denied('Operator belum memiliki User Skill untuk Part Number ini.')
  }
  if (
    role !== 'leader' &&
    !workAreas.some((area) =>
      area.line === item.line && area.type === item.type && area.process === item.process,
    )
  ) {
    return denied('Kanban ini berada di luar WorkArea operator.')
  }
  return { ok: true }
}

function operatorTypes(role: string): string[] {
  if (role === 'operator_assy') return ['Assy']
  if (role === 'operator_sub_assy') return ['Sub_Assy']
  if (role === 'operator_both') return ['Assy', 'Sub_Assy']
  return []
}

function matchesOperatorArea(role: string, item: QueueAccessItem, areas: AreaKey[]): boolean {
  if (!['operator_assy', 'operator_sub_assy', 'operator_both'].includes(role)) return false
  return areas.some((area) => {
    if (area.line !== item.line || area.type !== item.type) return false
    if (role === 'operator_assy' && item.type !== 'Assy') return false
    if (role === 'operator_sub_assy' && item.type !== 'Sub_Assy') return false
    if (role === 'operator_both' && item.type !== 'Assy' && item.type !== 'Sub_Assy') return false
    return area.partNumbers.length === 0 || area.partNumbers.includes(item.partNumber)
  })
}

/**
 * Prisma filter for an operator's queue reads. Unknown roles and operators
 * without a valid area configuration match nothing (fail closed).
 */
export function operatorQueueWhere(role: string, areas: AreaKey[]): Record<string, unknown> {
  if (role === 'admin' || role === 'leader' || role === 'management') return {}
  const types = operatorTypes(role)
  if (types.length === 0 || areas.length === 0) return { id: { in: [] } }
  const scoped = areas.filter((area) => types.includes(area.type))
  if (scoped.length === 0) return { id: { in: [] } }
  return {
    AND: [
      { type: { in: types } },
      {
        OR: scoped.map((area) => ({
          line: area.line,
          type: area.type,
          ...(area.partNumbers.length > 0 ? { partNumber: { in: area.partNumbers } } : {}),
        })),
      },
    ],
  }
}

export function visibleQueueItems<T extends QueueAccessItem>(
  role: string,
  items: T[],
  areas: AreaKey[],
  context: QueueAccessContext = {},
): T[] {
  if (role === 'admin') return items
  if (role === 'leader' || role === 'management') {
    return items.filter((item) =>
      !isRobotGPlannedQueueItem(item) || robotGQueueScheduleState(item, context.now) === 'active',
    )
  }
  if (operatorTypes(role).length === 0) return []
  return items.filter((item) => {
    if (!matchesOperatorArea(role, item, areas)) return false
    if (!isRobotGPlannedQueueItem(item)) return true
    return authorizeQueueExecution(
      role,
      item,
      context.effectiveShift ?? null,
      context.partSkills,
      context.now,
      context.workAreas,
    ).ok
  })
}

export function authorizePrint(
  role: string,
  item: QueueAccessItem,
  areas: AreaKey[],
  effectiveShift: 1 | 2 | null,
  context: Pick<QueueAccessContext, 'partSkills' | 'workAreas' | 'now'> = {},
): AuthorizationResult {
  if (!['operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'].includes(role)) {
    return denied('Role ini tidak memiliki izin untuk mencetak kanban.')
  }
  if (item.archived) {
    return denied('Antrean sudah dibatalkan dan tidak dapat dicetak.')
  }
  const scheduleAccess = authorizeQueueExecution(
    role,
    item,
    effectiveShift,
    context.partSkills,
    context.now,
    context.workAreas,
  )
  if (!scheduleAccess.ok) return scheduleAccess
  // Admin is superuser: any area, any shift. Stock and status validation still run downstream.
  if (role === 'admin') return { ok: true }
  // Leader keeps the area bypass but loses the cross-shift print bypass.
  if (role !== 'leader' && !matchesOperatorArea(role, item, areas)) {
    return denied('Kanban ini berada di luar area kerja operator.')
  }
  if (effectiveShift !== 1 && effectiveShift !== 2) {
    return denied('Shift akun belum dapat ditentukan. Hubungi Admin untuk memperbaiki konfigurasi shift.')
  }
  if (item.targetShift !== 1 && item.targetShift !== 2) {
    return denied('Antrean belum memiliki target shift dan tidak dapat dicetak.')
  }
  if (item.targetShift !== effectiveShift) {
    return denied(`Khusus operator Shift ${item.targetShift}.`)
  }
  return { ok: true }
}

export function authorizeQueueMutation(
  role: string,
  item: QueueAccessItem,
  areas: AreaKey[],
  fields: string[],
  context: QueueAccessContext & { nextStatus?: string } = {},
): AuthorizationResult {
  const privileged = role === 'admin' || role === 'leader'
  if (fields.some((field) => field === 'status')) {
    if (!privileged) return denied('Hanya admin atau leader yang dapat mengubah status.')
    if (
      isRobotGPlannedQueueItem(item) &&
      context.nextStatus === 'waiting' &&
      (item.status === 'running' || item.status === 'complete')
    ) {
      return denied('Pekerjaan Weekly Plan sudah dimulai atau selesai dan tidak dapat dikembalikan ke antrean.')
    }
    if (
      isRobotGPlannedQueueItem(item) &&
      context.nextStatus !== 'waiting'
    ) {
      const scheduleAccess = authorizeQueueExecution(
        role,
        item,
        context.effectiveShift ?? null,
        context.partSkills,
        context.now,
        context.workAreas,
      )
      if (!scheduleAccess.ok) return scheduleAccess
    }
    return { ok: true }
  }
  if (role === 'leader') return { ok: true }
  if (!['operator_assy', 'operator_sub_assy', 'operator_both'].includes(role)) {
    return denied('Role ini tidak dapat mengubah antreian.')
  }
  if (!matchesOperatorArea(role, item, areas)) {
    return denied('Kanban ini berada di luar area kerja operator.')
  }
  if (isRobotGPlannedQueueItem(item)) {
    return authorizeQueueExecution(
      role,
      item,
      context.effectiveShift ?? null,
      context.partSkills,
      context.now,
      context.workAreas,
    )
  }
  return { ok: true }
}
