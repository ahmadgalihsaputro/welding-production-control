import type { ProductionPartRecord } from './masterApi'
import type { ProductionCalendarSource } from './settingsApi'
import type { WeeklyProductionPlan } from './weeklyPlanApi'
import { collectDatesInPeriod, distributeDays, restoreDistributedDays, weeklyQtyFromSavedDays, type DistributedDay } from './weeklyPlanLib'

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
  let dates = [...new Set(plan.lines.flatMap((line) => line.days.map((day) => day.collectDate.slice(0, 10))))].sort()
  if (dates.length === 0) {
    dates = collectDatesInPeriod(calendar, plan.periodStart.slice(0, 10), plan.periodEnd.slice(0, 10))
  }
  const lines: WeeklyPlanFormLine[] = plan.lines.map((line) => {
    const totalQty = weeklyQtyFromSavedDays(line.days, line.customerCollectQty)
    return {
      partNumber: line.partNumber,
      part: parts.find((part) => part.partNumber === line.partNumber),
      productionLine: line.line,
      packaging: line.qtyPerKanban,
      masterDataStatus: line.masterDataStatus,
      masterDataIssues: line.masterDataIssues ?? [],
      weeklyTotalQty: String(totalQty),
      distributedDays: restoreDistributedDays(
        line.days.map((day) => ({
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
