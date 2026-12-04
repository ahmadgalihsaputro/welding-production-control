import { api } from './api'
import type {
  CompletedBox,
  NgShiftRecord,
  ProdStatus,
  ProductionRequest,
  ProductionShiftRecord,
  QueueAuditEntry,
  QueueItem,
  QueuePriority,
  QueueType,
  RobotLine,
  ScheduleItem,
  ScannedKanban,
  ShiftNumber,
} from '../types'

export type ApiQueueType = 'Assy' | 'Sub_Assy' | 'Press_Part' | 'Child_Part' | 'Bolt' | 'Nut'

export interface ApiQueueItem {
  id: string
  no: number
  partNumber: string
  model: string
  type: ApiQueueType
  line: string | null
  process: string | null
  sourceShift: number | null
  targetShift: number | null
  kanban: string
  taken: number
  kanbanQuantity?: number | null
  printedQty: number
  printedKanbans: number
  printStatus: 'pending' | 'printing' | 'printed' | 'unknown'
  collectDate: string | null
  stock: number
  time: string
  priority: string
  status: string
}

export interface ApiProductionRequest {
  id: string
  code: string
  partNumber: string
  model: string
  type: ApiQueueType
  line: string
  process: string | null
  qty: number
  sourceShift: number | null
  scannedAt: string
  status: 'pending' | 'allocated'
  targetShift: number | null
}

export interface ApiCompletedBox {
  id: string
  partNumber: string
  type: ApiQueueType
  line: string | null
  qty: number
  kanban: string
  completedAt: string
  completedAtEpoch: number | string | null
  date: string | null
  operator: string
  shift: number | null
}

export interface ApiAuditLog {
  id: string
  time: string
  title: string
  detail: string
  type: string
  line: string | null
  process: string | null
}

export interface ApiProductionShiftRecord {
  id: string
  date: string
  partNumber: string
  type: ApiQueueType
  process: string | null
  shift: number
  ok: number
  ng: number
  operator: string
  time: string
  line: string
  updatedAtEpoch: number | string | null
}

export interface ApiNgShiftRecord {
  id: string
  date: string
  partNumber: string
  type: ApiQueueType
  shift: number
  ng: number
  operator: string
  time: string
  line: string
  updatedAtEpoch: number | string | null
}

export interface ApiPrintResult {
  ok: boolean
  box: ApiCompletedBox
  totalQty: number
  completedKanbans: number
  totalKanbans: number
  printedQty: number
}

export function toUiType(type: ApiQueueType): QueueType {
  switch (type) {
    case 'Assy': return 'Assy'
    case 'Sub_Assy': return 'Sub Assy'
    case 'Press_Part': return 'Press Part'
    case 'Child_Part': return 'Child Part'
    case 'Bolt': return 'Bolt'
    case 'Nut': return 'Nut'
  }
}

export function toApiType(type: QueueType): ApiQueueType {
  switch (type) {
    case 'Assy': return 'Assy'
    case 'Sub Assy': return 'Sub_Assy'
    case 'Press Part': return 'Press_Part'
    case 'Child Part': return 'Child_Part'
    case 'Bolt': return 'Bolt'
    case 'Nut': return 'Nut'
  }
}

function toUiLine(line: string | null | undefined): RobotLine {
  return line ?? 'Robot G'
}

function toShift(value: number | null | undefined): ShiftNumber | undefined {
  return value === 2 ? 2 : value === 1 ? 1 : undefined
}

function timeOf(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function renumberQueue(items: QueueItem[]): QueueItem[] {
  const counters: Record<string, number> = {}
  return items.map((item) => {
    const key = `${item.line ?? 'Robot G'}:${item.type}:${item.targetShift ?? 'unassigned'}`
    counters[key] = (counters[key] ?? 0) + 1
    return { ...item, no: counters[key] }
  })
}

export function mapQueueItem(item: ApiQueueItem): QueueItem {
  return {
    id: item.id,
    no: item.no,
    partNumber: item.partNumber,
    model: item.model,
    type: toUiType(item.type),
    line: toUiLine(item.line),
    process: item.process ?? undefined,
    sourceShift: toShift(item.sourceShift),
    targetShift: toShift(item.targetShift),
    kanban: item.kanban,
    taken: item.taken,
    kanbanQuantity: item.kanbanQuantity ?? undefined,
    printedQty: item.printedQty,
    printedKanbans: item.printedKanbans,
    printStatus: item.printStatus,
    collectDate: item.collectDate,
    stock: item.stock,
    time: timeOf(item.time),
    priority: (['urgent', 'normal', 'low'] as string[]).includes(item.priority)
      ? (item.priority as QueuePriority)
      : 'normal',
    status: item.status === 'running' ? 'running' : item.status === 'complete' ? 'complete' : 'waiting',
  }
}

export function mapRequest(item: ApiProductionRequest): ProductionRequest {
  return {
    id: item.id,
    code: item.code,
    partNumber: item.partNumber,
    model: item.model,
    type: toUiType(item.type),
    line: toUiLine(item.line),
    process: item.process ?? undefined,
    qty: item.qty,
    sourceShift: toShift(item.sourceShift),
    scannedAt: timeOf(item.scannedAt),
    status: item.status,
    targetShift: toShift(item.targetShift),
  }
}

export function mapCompletedBox(box: ApiCompletedBox): CompletedBox {
  return {
    id: box.id,
    partNumber: box.partNumber,
    type: toUiType(box.type),
    line: toUiLine(box.line),
    qty: box.qty,
    kanban: box.kanban,
    completedAt: timeOf(box.completedAt),
    completedAtEpoch:
      box.completedAtEpoch === null ? undefined : Number(box.completedAtEpoch),
    date: box.date ?? undefined,
    operator: box.operator,
    shift: toShift(box.shift),
  }
}

export function mapAudit(entry: ApiAuditLog): QueueAuditEntry {
  return {
    id: entry.id,
    time: timeOf(entry.time),
    title: entry.title,
    detail: entry.detail,
    type: toUiType(entry.type as ApiQueueType),
    line: entry.line ? toUiLine(entry.line) : undefined,
    process: entry.process ?? undefined,
  }
}

export function mapProductionShiftRecord(record: ApiProductionShiftRecord): ProductionShiftRecord {
  return {
    id: record.id,
    date: record.date,
    partNumber: record.partNumber,
    type: toUiType(record.type),
    process: record.process ?? undefined,
    shift: record.shift === 2 ? 2 : 1,
    ok: record.ok,
    ng: record.ng,
    operator: record.operator,
    time: record.time,
    line: record.line,
    updatedAtEpoch:
      record.updatedAtEpoch === null ? undefined : Number(record.updatedAtEpoch),
  }
}

export function mapNgShiftRecord(record: ApiNgShiftRecord): NgShiftRecord {
  return {
    id: record.id,
    date: record.date,
    partNumber: record.partNumber,
    type: toUiType(record.type),
    shift: record.shift === 2 ? 2 : 1,
    ng: record.ng,
    operator: record.operator,
    time: record.time,
    line: record.line,
    updatedAtEpoch:
      record.updatedAtEpoch === null ? undefined : Number(record.updatedAtEpoch),
  }
}

export interface ApiScheduleItem {
  id: string
  partNumber: string
  model: string
  target: number
  actual: number
  status: string
  shift: number
  dueTime: string
  line: string
  createdAt?: string
  updatedAt?: string
}

export function mapScheduleItem(item: ApiScheduleItem): ScheduleItem {
  return {
    id: item.id,
    partNumber: item.partNumber,
    model: item.model,
    target: item.target,
    actual: item.actual,
    status: (['running', 'waiting', 'complete', 'paused'] as string[]).includes(item.status)
      ? (item.status as ProdStatus)
      : 'waiting',
    shift: item.shift === 2 ? 2 : 1,
    dueTime: item.dueTime,
    line: item.line,
    updatedAt: item.updatedAt,
  }
}

export interface ScheduleInput {
  partNumber: string
  model: string
  target: number
  shift: 1 | 2
  dueTime: string
  line: string
}

export interface ApiCollectPlan {
  id: string
  collectDate: string
  deliveryDate: string | null
  period: number | null
  collectShift: number
  line: string
  partNumber: string
  model: string
  planPcs: number
  planKanban: number
  qtyPerKanbanAtPlan: number
  plannedPcs: number
  plannedKanban: number
  scannedPcs: number
  scannedKanban: number
  remainingPcs: number
  remainingKanban: number
  overPcs: number
  overKanban: number
  status: string
  planStatus?: string
  note: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export interface CollectPlanInput {
  collectDate: string
  deliveryDate?: string | null
  period?: number | null
  collectShift: 1 | 2
  line: string
  partNumber: string
  planPcs: number
  note?: string | null
}

export interface CollectPlanUpdateInput extends Partial<CollectPlanInput> {
  status?: string
  recalculateKanban?: boolean
}

export interface CollectPlanPreview {
  partNumber: string
  model: string
  planPcs: number
  qtyPerKanbanMaster: number
  planKanban: number
}

export async function listCollectPlans(params?: {
  collectDate?: string
  collectShift?: number
  line?: string
  partNumber?: string
}): Promise<ApiCollectPlan[]> {
  const query = new URLSearchParams()
  if (params?.collectDate) query.set('collectDate', params.collectDate)
  if (params?.collectShift) query.set('collectShift', String(params.collectShift))
  if (params?.line) query.set('line', params.line)
  if (params?.partNumber) query.set('partNumber', params.partNumber)
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return api.get<ApiCollectPlan[]>(`/production/collect-plans${suffix}`)
}

export async function previewCollectPlan(input: {
  partNumber: string
  planPcs: number
}): Promise<CollectPlanPreview> {
  return api.post<CollectPlanPreview>('/production/collect-plans/preview', input)
}

export async function createCollectPlan(input: CollectPlanInput): Promise<ApiCollectPlan> {
  return api.post<ApiCollectPlan>('/production/collect-plans', input)
}

export async function updateCollectPlan(
  id: string,
  input: CollectPlanUpdateInput,
): Promise<ApiCollectPlan> {
  return api.patch<ApiCollectPlan>(`/production/collect-plans/${id}`, input)
}

export async function deleteCollectPlan(id: string): Promise<void> {
  await api.delete(`/production/collect-plans/${id}`)
}

export async function listSchedules(params?: { line?: string; shift?: number }): Promise<ScheduleItem[]> {
  const query = new URLSearchParams()
  if (params?.line && params.line !== 'all') query.set('line', params.line)
  if (params?.shift) query.set('shift', String(params.shift))
  const suffix = query.toString() ? `?${query.toString()}` : ''
  const items = await api.get<ApiScheduleItem[]>(`/production/schedules${suffix}`)
  return items.map(mapScheduleItem)
}

export async function createSchedule(input: ScheduleInput): Promise<ScheduleItem> {
  const item = await api.post<ApiScheduleItem>('/production/schedules', input)
  return mapScheduleItem(item)
}

export async function updateSchedule(
  id: string,
  input: Partial<ScheduleInput> & { actual?: number; status?: ProdStatus },
): Promise<ScheduleItem> {
  const item = await api.patch<ApiScheduleItem>(`/production/schedules/${id}`, input)
  return mapScheduleItem(item)
}

export async function deleteSchedule(id: string): Promise<void> {
  await api.delete(`/production/schedules/${id}`)
}

export async function loadProductionState() {
  const [requests, queue, completed, audit] = await Promise.all([
    api.get<ApiProductionRequest[]>('/production/requests'),
    api.get<ApiQueueItem[]>('/production/queue'),
    api.get<ApiCompletedBox[]>('/report/completed-boxes'),
    api.get<ApiAuditLog[]>('/production/audit'),
  ])
  return {
    requests: requests.map(mapRequest),
    items: renumberQueue(queue.map(mapQueueItem)),
    completed: completed.map(mapCompletedBox),
    audit: audit.map(mapAudit),
  }
}

export async function scanProductionKanban(scan: ScannedKanban): Promise<ProductionRequest> {
  const created = await api.post<ApiProductionRequest>('/production/requests/scan', {
    code: scan.code.trim(),
    sourceShift: scan.sourceShift,
  })
  return mapRequest(created)
}

export async function allocateProductionRequest(
  id: string,
  targetShift: ShiftNumber,
): Promise<QueueItem> {
  const result = await api.post<{ ok: boolean; item: ApiQueueItem }>(
    `/production/requests/${id}/allocate`,
    { targetShift },
  )
  return mapQueueItem(result.item)
}

export async function allocateQueueItem(
  id: string,
  targetShift: ShiftNumber,
): Promise<QueueItem> {
  const result = await api.post<{ ok: boolean; item: ApiQueueItem }>(
    `/production/queue/${id}/allocate`,
    { targetShift },
  )
  return mapQueueItem(result.item)
}

export async function printProductionKanban(id: string, operator: string): Promise<ApiPrintResult> {
  return api.post<ApiPrintResult>(`/production/queue/${id}/print`, { operator })
}

export interface QueueLabelData {
  kanbanType: string
  partType: string
  partNumber: string
  model: string
  line: string
  process: string
  quantity: number
  storeLocation: string
  nextProcess: string
  payload: string
  shift?: number
  status?: string
}

export async function getQueueLabel(id: string): Promise<{
  quantity: number
  kanbanNumber: number
  totalKanbans: number
  label: QueueLabelData
}> {
  return api.get(`/production/queue/${id}/label`)
}

export async function updateQueuePriority(id: string, priority: QueuePriority): Promise<void> {
  await api.patch(`/production/queue/${id}`, { priority })
}

export async function reorderProductionQueue(ids: string[]): Promise<void> {
  await api.put('/production/queue/order', { ids })
}

export async function loadShiftResults(params?: {
  date?: string
  line?: string
  type?: QueueType
}): Promise<ProductionShiftRecord[]> {
  const query = new URLSearchParams()
  if (params?.date) query.set('date', params.date)
  if (params?.line) query.set('line', params.line)
  if (params?.type) query.set('type', toApiType(params.type))
  const suffix = query.toString() ? `?${query.toString()}` : ''
  const records = await api.get<ApiProductionShiftRecord[]>(`/production/results${suffix}`)
  return records.map(mapProductionShiftRecord)
}

export async function loadNgRecords(params?: {
  date?: string
  line?: string
}): Promise<NgShiftRecord[]> {
  const query = new URLSearchParams()
  if (params?.date) query.set('date', params.date)
  if (params?.line) query.set('line', params.line)
  const suffix = query.toString() ? `?${query.toString()}` : ''
  const records = await api.get<ApiNgShiftRecord[]>(`/production/ng${suffix}`)
  return records.map(mapNgShiftRecord)
}

export async function saveShiftResult(input: {
  date: string
  partNumber: string
  type: QueueType
  shift: ShiftNumber
  ok: number
  ng: number
  line: string
  process?: string
}): Promise<ProductionShiftRecord> {
  const record = await api.post<ApiProductionShiftRecord>('/production/results', {
    ...input,
    type: toApiType(input.type),
  })
  return mapProductionShiftRecord(record)
}

export async function saveNgResult(input: {
  date: string
  partNumber: string
  type: QueueType
  shift: ShiftNumber
  ng: number
  line: string
}): Promise<NgShiftRecord> {
  const record = await api.post<ApiNgShiftRecord>('/production/ng', {
    ...input,
    type: toApiType(input.type),
  })
  return mapNgShiftRecord(record)
}
