import { robotGQueueScheduleState } from '../../shared/queueAccess.js'

export interface ScheduledQueueUnit {
  partNumber: string
  productionDate: string
  targetShift: 1 | 2
  pcs: number
}

export interface ScheduledQueueItem {
  id: string
  no: number
  partNumber: string
  line: string | null
  type: string
  productionDate: Date | string | null
  targetShift: number | null
  planStatus: string | null
  taken: number
  status: string
  printStatus: string
  printedQty: number
  printedKanbans: number
  archived: boolean
}

export type WeeklyPlanQueueEditBlocker = {
  code: 'QUEUE_ITEM_LOCKED' | 'PAST_SCHEDULE_LOCKED' | 'INVALID_SCHEDULE_LOCKED'
  queueItemId?: string
  partNumber: string
  productionDate: string | null
  targetShift: number | null
  message: string
}

export type WeeklyPlanQueueReconciliation =
  | { ok: true; keepIds: string[]; archiveIds: string[]; createUnits: ScheduledQueueUnit[] }
  | { ok: false; blockers: WeeklyPlanQueueEditBlocker[] }

function slotKey(item: Pick<ScheduledQueueUnit, 'partNumber' | 'productionDate' | 'targetShift'>) {
  return `${item.partNumber}|${item.productionDate}|${item.targetShift}`
}

function editable(item: ScheduledQueueItem) {
  return item.status === 'waiting' && item.printStatus === 'pending' &&
    item.printedQty === 0 && item.printedKanbans === 0
}

export function reconcileWeeklyPlanQueue(
  existingItems: readonly ScheduledQueueItem[],
  desiredUnits: readonly ScheduledQueueUnit[],
  now = new Date(),
): WeeklyPlanQueueReconciliation {
  const existingBySlot = new Map<string, ScheduledQueueItem[]>()
  const blockers: WeeklyPlanQueueEditBlocker[] = []
  for (const item of existingItems) {
    if (item.archived) continue
    const slot = item.productionDate instanceof Date
      ? item.productionDate.toISOString().slice(0, 10)
      : item.productionDate?.slice(0, 10)
    const state = robotGQueueScheduleState(item, now)
    if (!slot || (item.targetShift !== 1 && item.targetShift !== 2) ||
        state === null || state === 'invalid') {
      blockers.push({
        code: 'INVALID_SCHEDULE_LOCKED',
        queueItemId: item.id,
        partNumber: item.partNumber,
        productionDate: slot || null,
        targetShift: item.targetShift,
        message: `Jadwal Kanban ${item.id} tidak valid dan perlu diperiksa Admin.`,
      })
      continue
    }
    const key = slotKey({ partNumber: item.partNumber, productionDate: slot, targetShift: item.targetShift })
    existingBySlot.set(key, [...(existingBySlot.get(key) ?? []), item])
  }
  const desiredBySlot = new Map<string, ScheduledQueueUnit[]>()
  for (const unit of desiredUnits) {
    const key = slotKey(unit)
    desiredBySlot.set(key, [...(desiredBySlot.get(key) ?? []), unit])
  }

  const keepIds: string[] = []
  const archiveIds: string[] = []
  const createUnits: ScheduledQueueUnit[] = []
  const keys = [...new Set([...existingBySlot.keys(), ...desiredBySlot.keys()])].sort()
  for (const key of keys) {
    const existing = [...(existingBySlot.get(key) ?? [])].sort((a, b) => {
      const aLocked = robotGQueueScheduleState(a, now) === 'past' || !editable(a)
      const bLocked = robotGQueueScheduleState(b, now) === 'past' || !editable(b)
      return Number(bLocked) - Number(aLocked) || a.no - b.no || a.id.localeCompare(b.id)
    })
    const wanted = [...(desiredBySlot.get(key) ?? [])]
    const unmatched: ScheduledQueueItem[] = []
    for (const item of existing) {
      const match = wanted.findIndex((unit) => unit.pcs === item.taken)
      if (match < 0) unmatched.push(item)
      else {
        keepIds.push(item.id)
        wanted.splice(match, 1)
      }
    }

    for (const item of unmatched) {
      const state = robotGQueueScheduleState(item, now)
      const productionDate = item.productionDate instanceof Date
        ? item.productionDate.toISOString().slice(0, 10)
        : item.productionDate?.slice(0, 10) ?? null
      if (state === 'past') {
        blockers.push({
          code: 'PAST_SCHEDULE_LOCKED',
          queueItemId: item.id,
          partNumber: item.partNumber,
          productionDate,
          targetShift: item.targetShift!,
          message: `Pekerjaan ${item.partNumber} tanggal ${productionDate} shift ${item.targetShift} sudah lewat.`,
        })
      } else if (state === 'invalid' || state === null) {
        blockers.push({
          code: 'INVALID_SCHEDULE_LOCKED',
          queueItemId: item.id,
          partNumber: item.partNumber,
          productionDate,
          targetShift: item.targetShift,
          message: `Jadwal Kanban ${item.id} tidak valid dan perlu diperiksa Admin.`,
        })
      } else if (!editable(item)) {
        blockers.push({
          code: 'QUEUE_ITEM_LOCKED',
          queueItemId: item.id,
          partNumber: item.partNumber,
          productionDate,
          targetShift: item.targetShift!,
          message: `Kanban ${item.id} sudah dimulai atau diproses cetak.`,
        })
      } else {
        archiveIds.push(item.id)
      }
    }

    for (const unit of wanted) {
      const state = robotGQueueScheduleState({
        line: 'Robot G',
        type: 'Assy',
        planStatus: 'planned',
        productionDate: unit.productionDate,
        targetShift: unit.targetShift,
        partNumber: unit.partNumber,
      }, now)
      if (state === 'past') {
        blockers.push({
          code: 'PAST_SCHEDULE_LOCKED',
          partNumber: unit.partNumber,
          productionDate: unit.productionDate,
          targetShift: unit.targetShift,
          message: `Tidak dapat menambah pekerjaan ${unit.partNumber} pada tanggal ${unit.productionDate} shift ${unit.targetShift} yang sudah lewat.`,
        })
      } else if (state === 'invalid' || state === null) {
        blockers.push({
          code: 'INVALID_SCHEDULE_LOCKED',
          partNumber: unit.partNumber,
          productionDate: unit.productionDate,
          targetShift: unit.targetShift,
          message: `Jadwal baru ${unit.partNumber} tanggal ${unit.productionDate} shift ${unit.targetShift} tidak valid.`,
        })
      } else {
        createUnits.push(unit)
      }
    }
  }

  return blockers.length > 0
    ? { ok: false, blockers }
    : { ok: true, keepIds, archiveIds, createUnits }
}
