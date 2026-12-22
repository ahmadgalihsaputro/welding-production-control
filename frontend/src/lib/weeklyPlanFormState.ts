import type { ProductionPartRecord } from './masterApi'
import type { ProductionCalendarSource } from './settingsApi'
import { ApiError } from './api'
import type { WeeklyPlanCreateInput, WeeklyProductionPlan } from './weeklyPlanApi'
import { activeWeeklyPlanDays, activeWeeklyPlanLineDemand, activeWeeklyPlanLines } from './savedPlanView'
import { collectDatesInPeriod, distributeDays, restoreDistributedDays, type DistributedDay } from './weeklyPlanLib'

export interface WeeklyPlanCreateRequest {
  requestId: string
  input: WeeklyPlanCreateInput
}

export function retainWeeklyPlanCreateRequest(
  current: WeeklyPlanCreateRequest | null,
  input: WeeklyPlanCreateInput,
  createRequestId: () => string,
): WeeklyPlanCreateRequest {
  return current ?? { requestId: createRequestId(), input }
}

export function getWeeklyPlanCreateMode(
  pending: WeeklyPlanCreateRequest | null,
  currentInputIsPilot: boolean,
  operationsEnabled: boolean | null,
): 'scheduled' | 'draft' | 'blocked' {
  if (pending) return 'scheduled'
  if (!currentInputIsPilot) return 'draft'
  return operationsEnabled === true ? 'scheduled' : 'blocked'
}

export function weeklyPlanCreateWasRejected(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 400) return true
  if (!error.details || typeof error.details !== 'object') return false
  const code = Reflect.get(error.details, 'code')
  if (error.status === 423) return code === 'STAGE4_OPERATIONS_DISABLED'
  return error.status === 409 && [
    'STAGE4_NOT_READY',
    'WEEKLY_PLAN_CREATE_CONFLICT',
    'WEEKLY_PLAN_NUMBER_CONFLICT',
    'WEEKLY_PLAN_SCHEDULE_CONFLICT',
    'WEEKLY_PLAN_SCHEDULE_RECONCILIATION_REQUIRED',
  ].includes(String(code))
}

export interface WeeklyPlanFormLine {
  partNumber: string
  part?: ProductionPartRecord
  productionLine: string
  packaging: number | null
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  masterDataIssues: string[]
  weeklyTotalQty: string
  distributedDays: DistributedDay[]
}

export interface WeeklyPlanFormState {
  period: {
    start: string
    end: string
    valid: boolean
    collectDates: string[]
    workingDays: number
  }
  lines: WeeklyPlanFormLine[]
  removedCollectQty: { partNumber: string; days: DistributedDay[] }[]
}

export async function loadWeeklyPlanFormSnapshot(
  id: string,
  getPlan: (id: string) => Promise<WeeklyProductionPlan>,
  getCalendar: () => Promise<ProductionCalendarSource>,
  parts: ProductionPartRecord[],
) {
  const [plan, calendar] = await Promise.all([getPlan(id), getCalendar()])
  if (plan.id !== id) throw new Error('Rencana yang dimuat tidak sesuai dengan halaman ini.')
  const activeLines = activeWeeklyPlanLines(plan.lines)
  let dates = [...new Set(activeLines.flatMap((line) =>
    activeWeeklyPlanDays(line.days).map((day) => day.collectDate.slice(0, 10))))].sort()
  if (dates.length === 0) {
    dates = collectDatesInPeriod(calendar, plan.periodStart.slice(0, 10), plan.periodEnd.slice(0, 10))
  }
  const lines: WeeklyPlanFormLine[] = activeLines.map((line) => {
    const days = activeWeeklyPlanDays(line.days)
    const totalQty = activeWeeklyPlanLineDemand(line)
    return {
      partNumber: line.partNumber,
      part: parts.find((part) => part.partNumber === line.partNumber),
      productionLine: line.line,
      packaging: line.qtyPerKanban,
      masterDataStatus: line.masterDataStatus,
      masterDataIssues: line.masterDataIssues ?? [],
      weeklyTotalQty: String(totalQty),
      distributedDays: restoreDistributedDays(
        days.map((day) => ({
          collectDate: day.collectDate.slice(0, 10),
          customerCollectQty: day.customerCollectQty,
        })),
        totalQty, dates, line.qtyPerKanban,
      ),
    }
  })
  return {
    id, plan, calendar,
    form: {
      period: {
        start: plan.periodStart.slice(0, 10),
        end: plan.periodEnd.slice(0, 10),
        valid: dates.length > 0,
        collectDates: dates,
        workingDays: dates.length,
      },
      lines,
      removedCollectQty: [],
    } satisfies WeeklyPlanFormState,
  }
}

export type WeeklyPlanFormAction =
  | { type: 'load'; period: WeeklyPlanFormState['period']; lines: WeeklyPlanFormLine[] }
  | { type: 'draftPeriod'; field: 'start' | 'end'; value: string }
  | {
      type: 'reconcile'
      period: Omit<WeeklyPlanFormState['period'], 'valid' | 'collectDates' | 'workingDays'>
      dates: string[]
      lines: WeeklyPlanFormLine[]
      removedCollectQty: WeeklyPlanFormState['removedCollectQty']
    }
  | { type: 'add'; line: WeeklyPlanFormLine }
  | { type: 'editQuantity'; index: number; value: string }
  | { type: 'quantity'; index: number; value: string; dates: string[] }
  | { type: 'normalize'; index: number; value: string }
  | { type: 'remove'; partNumber: string }
  | { type: 'restore'; state: WeeklyPlanFormState }

export function weeklyPlanFormReducer(
  state: WeeklyPlanFormState,
  action: WeeklyPlanFormAction,
): WeeklyPlanFormState {
  switch (action.type) {
    case 'load':
      return { period: action.period, lines: action.lines, removedCollectQty: [] }
    case 'draftPeriod':
      return {
        ...state,
        period: {
          ...state.period,
          [action.field]: action.value,
          valid: false,
        },
      }
    case 'reconcile':
      return {
        period: {
          ...action.period,
          valid: true,
          collectDates: action.dates,
          workingDays: action.dates.length,
        },
        lines: action.lines,
        removedCollectQty: action.removedCollectQty,
      }
    case 'add':
      return { ...state, lines: [...state.lines, action.line] }
    case 'editQuantity':
      return {
        ...state,
        lines: state.lines.map((line, index) => index === action.index
          ? { ...line, weeklyTotalQty: action.value }
          : line),
      }
    case 'quantity':
      return {
        ...state,
        lines: state.lines.map((line, index) => index === action.index
          ? {
              ...line,
              weeklyTotalQty: action.value,
              distributedDays: action.value !== '' && action.dates.length > 0 && line.packaging
                ? distributeDays(Number(action.value), action.dates, line.packaging)
                : [],
            }
          : line),
      }
    case 'normalize':
      return {
        ...state,
        lines: state.lines.map((line, index) => index === action.index
          ? { ...line, weeklyTotalQty: action.value }
          : line),
      }
    case 'remove': {
      return {
        ...state,
        lines: state.lines.filter((line) => line.partNumber !== action.partNumber),
        removedCollectQty: state.removedCollectQty.filter((entry) => entry.partNumber !== action.partNumber),
      }
    }
    case 'restore':
      return action.state
  }
}
