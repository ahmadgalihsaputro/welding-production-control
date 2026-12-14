import { api, ApiError, describeApiError } from './api'
import type {
  WeeklyProductionPlan,
  WeeklyPlanListResponse,
  WeeklyPlanCreateInput,
  WeeklyPlanCancelInput,
  WeeklyPlanStatus,
  WeeklyPlanCalculateResponse,
} from '../types'

export async function listWeeklyPlans(params?: {
  status?: string
  page?: number
  take?: number
}): Promise<WeeklyPlanListResponse> {
  const search = new URLSearchParams()
  if (params?.status) search.set('status', params.status)
  if (params?.page) search.set('page', String(params.page))
  if (params?.take) search.set('take', String(params.take))
  return api.get<WeeklyPlanListResponse>(`/weekly-plan?${search.toString()}`)
}

export async function getWeeklyPlan(id: string): Promise<WeeklyProductionPlan> {
  return api.get<WeeklyProductionPlan>(`/weekly-plan/${id}`)
}

export async function createWeeklyPlan(input: WeeklyPlanCreateInput): Promise<WeeklyProductionPlan> {
  return api.post<WeeklyProductionPlan>('/weekly-plan', input)
}

export async function updateWeeklyPlan(id: string, input: WeeklyPlanCreateInput): Promise<WeeklyProductionPlan> {
  return api.patch<WeeklyProductionPlan>(`/weekly-plan/${id}`, input)
}

export async function cancelWeeklyPlan(id: string, input: WeeklyPlanCancelInput): Promise<WeeklyProductionPlan> {
  return api.post<WeeklyProductionPlan>(`/weekly-plan/${id}/cancel`, input)
}

export interface WeeklyPlanCalculateOptions {
  /** Persist allocation after calculating (backend: ?persist=1). */
  persist?: boolean
  /** Allow overwriting an already persisted allocation (backend: ?persistOverwrite=1). */
  persistOverwrite?: boolean
}

// Without options this is preview-only — no write flags are sent, so the
// database is untouched (Stage 4 stays non-operational until blockers close).
// The persist flags exist so the UI integration is ready; the production app
// must not pass them while the Stage 4 activation gate is closed.
export async function calculateWeeklyPlan(
  id: string,
  options: WeeklyPlanCalculateOptions = {},
): Promise<WeeklyPlanCalculateResponse> {
  const search = new URLSearchParams()
  if (options.persist) search.set('persist', '1')
  if (options.persistOverwrite) search.set('persistOverwrite', '1')
  const query = search.toString()
  return api.post<WeeklyPlanCalculateResponse>(`/weekly-plan/${id}/calculate${query ? `?${query}` : ''}`)
}

// 409 = DuplicateAllocationError: the plan already has a persisted allocation.
// The preview result stays intact so the user can decide to overwrite.
export function describePersistError(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    return 'Alokasi sudah tersimpan untuk rencana ini. Gunakan Timpa untuk menghitung ulang dan menimpa hasil lama.'
  }
  return describeApiError(error, 'Gagal menyimpan alokasi produksi.')
}

export { ApiError, describeApiError }
export type {
  WeeklyProductionPlan,
  WeeklyPlanListResponse,
  WeeklyPlanCreateInput,
  WeeklyPlanCancelInput,
  WeeklyPlanStatus,
  WeeklyPlanCalculateResponse,
}