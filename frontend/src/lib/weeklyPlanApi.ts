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

// Preview calculation only — no write flags are sent, so the
// database is untouched (Stage 4 stays non-operational until blockers close).
export async function calculateWeeklyPlan(id: string): Promise<WeeklyPlanCalculateResponse> {
  return api.post<WeeklyPlanCalculateResponse>(`/weekly-plan/${id}/calculate`)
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