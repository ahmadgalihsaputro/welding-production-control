export type Role =
  | 'operator_assy'
  | 'operator_sub_assy'
  | 'operator_both'
  | 'leader'
  | 'admin'
  | 'management'

export type QueueType = 'Assy' | 'Sub Assy' | 'Press Part' | 'Child Part' | 'Bolt' | 'Nut'
export type RobotLine = string
export type ShiftNumber = 1 | 2
export type QueuePriority = 'urgent' | 'normal' | 'low'

export interface ProductionWorkArea {
  id: string
  label: string
  line: RobotLine
  type: QueueType
  process: string
  partNumbers: string[]
}

export type Tone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | 'orange'
  | 'sky'

export type ProdStatus = 'running' | 'waiting' | 'complete' | 'paused'
export type StockStatus = 'safe' | 'low' | 'full' | 'empty'

export interface SessionUser {
  id: string
  name: string
  username: string
  employeeId: string
  role: Role
  roleLabel: string
  area: string
  line: string
  productionLine?: RobotLine
  productionWorkAreaId?: string
  currentShift?: ShiftNumber | null
  shiftMode?: 'rotating' | 'non_shift'
  shiftBase?: ShiftNumber
  shiftAnchorDate?: string | null
  email: string
  phone?: string
  status?: 'active' | 'inactive'
  initials: string
}

export interface DemoAccount extends SessionUser {
  password: string
}

export interface ScheduleItem {
  id: string
  partNumber: string
  model: string
  target: number
  actual: number
  status: ProdStatus
  shift: 1 | 2
  dueTime: string
  line: string
  updatedAt?: string
}

export interface QueueItem {
  id: string
  no: number
  partNumber: string
  model: string
  type: QueueType
  line?: RobotLine
  process?: string
  sourceShift?: ShiftNumber
  targetShift?: ShiftNumber
  kanban: string
  taken: number
  kanbanQuantity?: number
  printedQty?: number
  printedKanbans?: number
  printStatus?: 'pending' | 'printing' | 'printed' | 'unknown'
  collectDate?: string | null
  productionDate?: string | null
  weeklyPlanReleaseSlotId?: string | null
  weeklyPlanNumber?: string | null
  scheduleState?: 'scheduled' | 'active' | 'past' | 'invalid' | null
  stock: number
  time: string
  priority: QueuePriority
  status: 'waiting' | 'running' | 'complete'
}

export interface CompletedBox {
  id: string
  partNumber: string
  type: QueueType
  line?: RobotLine
  qty: number
  kanban: string
  completedAt: string
  completedAtEpoch?: number
  date?: string
  operator: string
  shift?: ShiftNumber
}

export interface QueueAuditEntry {
  id: string
  time: string
  title: string
  detail: string
  type: QueueType
  line?: RobotLine
  process?: string
}

export interface ScannedKanban {
  code: string
  partNumber: string
  model: string
  type: QueueType
  line?: RobotLine
  process?: string
  qty: number
  sourceShift?: ShiftNumber
}

export interface KanbanBarcodePayload {
  version: 1
  kanbanId: string
  partNumber: string
  line: string
  qty: number
  operator: string
  shift: ShiftNumber
  model: string
  storeLocation: string
  kanbanType: 'KD' | 'Reguler'
  partType: 'Assy' | 'Sub_Assy'
  process: string
  nextProcess: string
}

export interface ProductionRequest extends ScannedKanban {
  id: string
  line: RobotLine
  sourceShift?: ShiftNumber
  scannedAt: string
  status: 'pending' | 'allocated'
  targetShift?: ShiftNumber
}

export interface NgShiftRecord {
  id: string
  date: string
  partNumber: string
  type: QueueType
  shift: ShiftNumber
  ng: number
  operator: string
  time: string
  updatedAtEpoch?: number
  line: string
}

export interface ProductionShiftRecord {
  id: string
  date: string
  partNumber: string
  type: QueueType
  process?: string
  shift: ShiftNumber
  ok: number
  ng: number
  operator: string
  time: string
  line: string
  updatedAtEpoch?: number
}

export interface ProductionResult {
  id: string
  partNumber: string
  type: QueueType
  ok: number
  ng: number
  shift: 1 | 2
  operator: string
  time: string
  line: string
  date?: string
  process?: string
}

export interface MaterialRequest {
  id: string
  code: string
  partNumber: string
  boxes: number
  pcsPerBox: number
  status: 'waiting' | 'prepared' | 'picked' | 'complete'
  destination: string
  createdAt: string
  requester: string
}

export interface ExternalMaterial {
  id: string
  partNumber: string
  source: string
  need: number
  received: number
  requestedAt: string
  status: 'waiting' | 'partial' | 'received'
  priority: 'urgent' | 'normal' | 'low'
}

export interface StockItem {
  id: string
  partNumber: string
  description: string
  category: 'Assy' | 'Sub Assy' | 'Press Part' | 'Bolt/Nut' | 'Child Part'
  store: number
  buffer: number
  safetyStock: number
  maxStore: number
  packaging: number
  location: string
  status: StockStatus
}

export interface BufferItem {
  id: string
  partNumber: string
  qty: number
  kanban: string
  completedAt: string
  operator: string
  waitingMinutes: number
  status: 'pending' | 'stored'
}

export interface LedgerEntry {
  id: string
  time: string
  partNumber: string
  type: 'Opening' | 'Store In' | 'Supply Issue' | 'Collect Pickup' | 'Return Accepted' | 'Adjustment'
  qty: number
  balance: number
  location: string
  reference: string
  user: string
}

export interface MaterialAlert {
  id: string
  title: string
  detail: string
  count: string
  severity: 'danger' | 'warning' | 'info'
  partNumber?: string
}

export interface ActivityItem {
  id: string
  time: string
  title: string
  detail: string
  type: 'production' | 'material' | 'inventory' | 'system'
}

export interface MachineStatus {
  id: string
  name: string
  process: string
  status: 'running' | 'idle' | 'maintenance' | 'offline'
  load: number
  currentPart: string
}

export interface NotificationItem {
  id: string
  title: string
  body: string
  time: string
  unread: boolean
  tone: Tone
}

export interface AppUser {
  id: string
  employeeId: string
  name: string
  role: Role
  area: string
  line: string
  status: 'active' | 'inactive'
  lastLogin: string
  initials: string
}

export interface Device {
  id: string
  name: string
  type: 'Tablet' | 'PC' | 'Scanner' | 'Printer'
  location: string
  assignedTo: string
  status: 'online' | 'offline' | 'maintenance'
  lastSeen: string
  connectionType?: 'wireless' | 'bluetooth' | 'wired'
}

export interface ModelMaster {
  id: string
  code: string
  name: string
  assyParts: number
  subAssyParts: number
  status: 'active' | 'inactive'
  updatedAt: string
}

export interface PartMaster {
  id: string
  partNumber: string
  description: string
  category: 'Assy' | 'Sub Assy' | 'Press Part' | 'Bolt/Nut' | 'Bolt' | 'Nut' | 'Child Part'
  unit: string
  models: string[]
  line?: string
  process?: string
  status: 'active' | 'inactive'
}

export interface MachineMaster {
  id: string
  code: string
  name: string
  line: string
  processes: string[]
  status: 'active' | 'inactive' | 'maintenance'
}

export interface StockPolicy {
  id: string
  partNumber: string
  category: string
  packaging: number
  maxStore: number
  safetyStock: number
  container: string
  updatedAt: string
}

export interface InventoryLocation {
  id: string
  code: string
  name: string
  type: 'Buffer' | 'Store' | 'External' | 'Return'
  line: string
  capacity: number
  status: 'active' | 'inactive'
}

export interface ShiftConfig {
  id: string
  name: string
  start: string
  end: string
  breakStart: string
  breakEnd: string
  active: boolean
  workHours?: number
  operatorCount?: number
  maxOvertimeMinutes?: number
}

export interface KanbanConfig {
  id: string
  type: string
  prefix: string
  format: string
  fields: string[]
  template: string
  active: boolean
}

export interface TransactionRow {
  id: string
  code: string
  time: string
  partNumber: string
  type: string
  qty: number
  user: string
  location: string
  status: 'posted' | 'pending' | 'void'
}

export interface ChartSeries {
  name: string
  color: string
  values: number[]
  area?: boolean
  dashed?: boolean
}

export interface PermissionRow {
  feature: string
  operator_assy: 'yes' | 'no' | 'limited'
  operator_sub_assy: 'yes' | 'no' | 'limited'
  operator_both: 'yes' | 'no' | 'limited'
  leader: 'yes' | 'no' | 'limited'
  admin: 'yes' | 'no' | 'limited'
  management: 'yes' | 'no' | 'limited'
}

export interface RoutingStep {
  step: number
  process: string
  machine: string
  cycle: number
  status: 'active' | 'inactive'
}

export interface RoutingMaster {
  id: string
  partNumber: string
  model: string
  version: string
  effectiveDate: string
  steps: RoutingStep[]
}

export type WeeklyPlanStatus = 'draft' | 'approved' | 'cancelled'

export interface WeeklyPlanDay {
  id: string
  lineId: string
  active?: boolean
  collectDate: string
  customerCollectQty: number
  plannedKanban: number
  partialPcs: number
  cumulativeQty: number
  // Stage 4 persisted allocation. Null while the day has no saved allocation
  // (preview results are never written here).
  productionDate: string | null
  targetShift: number | null
  plannedQtyPcs: number | null
  allocationStatus: string | null
  allocationSnapshot?: unknown
  s1NormalMinutes: number | null
  s1OvertimeMinutes: number | null
  s1NormalSpareMinutes: number | null
  s1OvertimeSpareMinutes: number | null
  s1TotalSpareMinutes: number | null
  s2NormalMinutes: number | null
  s2OvertimeMinutes: number | null
  s2NormalSpareMinutes: number | null
  s2OvertimeSpareMinutes: number | null
  s2TotalSpareMinutes: number | null
  overloadMinutes: number | null
  backlogPcs: number | null
  // Stage 4 release. Null until the day has been released to the queue.
  releaseKey: string | null
  releasedAt: string | null
  updatedAt: string
}

export interface WeeklyPlanLine {
  id: string
  planId: string
  active?: boolean
  partNumber: string
  model: string
  line: string
  customerCollectQty: number
  qtyPerKanban: number
  qtyPerKanbanSource: string
  kanbanRequired: number
  remainderPcs: number
  cycleTimeSeconds: number | null
  cycleTimeUnit: string
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  masterDataIssues: string[] | null
  days: WeeklyPlanDay[]
  part?: {
    partNumber: string
    line: string
    type: string
    packaging: number
    cycleTime: number | null
    status: string
  }
}

export interface WeeklyProductionPlan {
  id: string
  planNumber: string
  revision: number
  periodStart: string
  periodEnd: string
  productionStart: string | null
  productionEnd: string | null
  workingDays: number
  hasOverload: boolean
  status: WeeklyPlanStatus
  notes: string | null
  cancelReason: string | null
  cancelledAt: string | null
  cancelledByName: string | null
  // Stage 4 approval. Present on approve; absent on legacy/cancelled responses.
  approvedAt?: string | null
  approvedByName?: string | null
  approvalReason?: string | null
  approvedOverload?: boolean
  createdById: string
  createdByName: string
  createdAt: string
  updatedAt: string
  lines: WeeklyPlanLine[]
}

export interface WeeklyPlanListResponse {
  data: WeeklyProductionPlan[]
  page: number
  take: number
  total: number
  totalPages: number
}

export interface WeeklyPlanCreateInput {
  planNumber?: string
  periodStart: string
  periodEnd: string
  notes?: string | null
  lines: ({
    partNumber: string
    customerCollectQty: number
  } | {
    partNumber: string
    days: {
      collectDate: string
      customerCollectQty: number
    }[]
  })[]
}

export type WeeklyPlanUpdateInput = WeeklyPlanCreateInput & { revision: number }

export interface WeeklyPlanCancelInput {
  reason?: string
}

// Stage 4 approval & production release. Mirrors backend/src/routes/weeklyPlan.ts
// (POST /weekly-plan/:id/approve, POST /weekly-plan/:id/release). NOTE: docs
// older than 2026-12-16 write /weekly-plans/ — the mounted path is singular.
export interface WeeklyPlanApprovalInput {
  /** Required (min 10 chars) only when the plan has overload. */
  reason?: string
}

export interface WeeklyPlanApprovalResponse {
  ok: true
  plan: {
    id: string
    planNumber: string
    status: WeeklyPlanStatus
    approvedByName: string
    approvedAt: string | null
    approvalReason: string | null
    hasOverload: boolean
    approvedOverload: boolean
  }
}

export interface WeeklyPlanReleaseInput {
  releaseReason: string
  /** Stable idempotency key: retries with the same key never create new QueueItems. */
  releaseKey?: string
  /** Legacy alias of releaseKey, kept for older callers. */
  queuePrefix?: string
}

export interface WeeklyPlanScheduleInput {
  expectedRevision: number
  previewFingerprint: string
  releaseReason: string
  releaseKey: string
  approvalReason?: string
  allowPartialBoxes?: boolean
}

export type WeeklyPlanReleaseDayStatus = 'success' | 'no-release-needed' | 'blocked-overload'

export interface WeeklyPlanReleaseDetail {
  dayId: string
  partNumber: string
  collectDate: string
  productionDate: string
  plannedQtyPcs: number
  backlogPcs: number
  releasedQty: number
  shiftAllocations?: { targetShift: ShiftNumber; releasedQty: number }[]
  status: WeeklyPlanReleaseDayStatus
}

export interface WeeklyPlanReleaseResponse {
  ok: true
  releasedDays: number
  createdQueueItems: number
  releaseBatch: string
  details: WeeklyPlanReleaseDetail[]
}

export interface WeeklyPlanFilters {
  status?: 'draft' | 'cancelled'
  search?: string
}

// Production Planning Engine types
// Mirrors backend/src/lib/productionPlanningCore.ts and the response of
// POST /weekly-plan/:id/calculate (backend/src/routes/weeklyPlan.ts).
export type AllocationStatus =
  | 'OK'
  | 'MASTER_DATA_MISSING'
  | 'KANBAN_FORCED_OVERTIME'
  | 'OVERLOAD'
  | 'NO_ACTIVE_SHIFT'

export interface KanbanUnitView {
  partNumber: string
  sequence: number
  pcs: number
  durationMinutes: number
  isPartial: boolean
}

export interface PartShiftAllocation {
  partNumber: string
  shift: 1 | 2
  totalPcs: number
  totalMinutes: number
  normalMinutes: number
  overtimeMinutes: number
}

export interface DailyAllocationLine {
  lineId: string
  partNumber: string
  roundedTargetPcs: number | null
  roundingPcs: number | null
  plannedQtyPcs: number
  totalMinutes: number
  cycleTimeSeconds: number | null
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  s1Pcs: number
  s2Pcs: number
  backlogPcs: number
  qtyPerKanban: number | null
  fullKanbanCount: number
  partialKanbanCount: number
  packagingBacklogPcs: number
}

export interface DailyAllocation {
  collectDate: string
  productionDate: string
  totalMinutes: number
  overloadMinutes: number
  allocationStatus: AllocationStatus
  warnings: string[]
  masterDataIssues: string[]
  targetShift: 1 | 2 | null
  normalMinutes: number
  overtimeMinutes: number
  normalSpareMinutes: number
  overtimeSpareMinutes: number
  totalSpareMinutes: number
  s1Units: KanbanUnitView[]
  s2Units: KanbanUnitView[]
  backlogUnits: KanbanUnitView[]
  partShiftAllocations: PartShiftAllocation[]
  lines: DailyAllocationLine[]
}

export interface WeeklySummary {
  totalMinutes: number
  totalBacklogMinutes: number
  totalBacklogPcs: number
  daysWithOverload: number
  daysWithMasterDataMissing: number
  daysWithForcedOvertime: number
}

export type WeeklyPlanReadinessDetail =
  | { code: 'SHIFT_CONFIG_AMBIGUOUS'; shift: 1 | 2; activeRows: number }
  | { code: 'SHIFT_CONFIG_INCOMPLETE'; shift: 1 | 2 }
  | { code: 'SHIFT_OVERTIME_LIMIT'; shift: 1 | 2; actualOvertimeMinutes: number; expectedOvertimeMinutes: number }
  | { code: 'NO_ACTIVE_SHIFT' }
  | { code: 'CALENDAR_SOURCE'; source: 'default' }
  | { code: 'CYCLE_TIME_MISSING' | 'PACKAGING_MISSING'; partNumber: string }
  | { code: 'NON_WORKING_DAY'; date: string }
  | { code: 'NO_DAILY_ALLOCATIONS' }
  | { code: 'STAGE4_OPERATIONS_DISABLED' }

export interface WeeklyPlanCalculateResponse {
  previewFingerprint: string
  operationalReady: boolean
  readinessBlockers?: string[]
  readinessDetails?: WeeklyPlanReadinessDetail[]
  persistResult: { daysUpdated: number; hasOverload: boolean } | null
  plan: {
    id: string
    planNumber: string
    revision: number
    status: WeeklyPlanStatus
    hasOverload: boolean
    lines: {
      id: string
      partNumber: string
      model: string
      line: string
      customerCollectQty: number
      cycleTimeSeconds: number | null
      masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
      days: {
        id: string
        collectDate: string
        customerCollectQty: number
      }[]
    }[]
  }
  weeklySummary: WeeklySummary
  dailyAllocations: DailyAllocation[]
}

export interface WeeklyPlanCalculationResult {
  plan: {
    id: string
    planNumber: string
    status: 'draft' | 'cancelled'
    lines: {
      id: string
      partNumber: string
      model: string
      line: string
      customerCollectQty: number
      cycleTimeSeconds: number | null
      masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
      days: {
        id: string
        collectDate: string
        customerCollectQty: number
      }[]
    }[]
  }
  dailyAllocations: DailyAllocation[]
}
