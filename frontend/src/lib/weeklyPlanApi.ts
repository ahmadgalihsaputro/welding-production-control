import { api, ApiError, describeApiError } from './api'
import type {
  WeeklyProductionPlan,
  WeeklyPlanListResponse,
  WeeklyPlanCreateInput,
  WeeklyPlanUpdateInput,
  WeeklyPlanCancelInput,
  WeeklyPlanStatus,
  WeeklyPlanCalculateResponse,
  WeeklyPlanApprovalInput,
  WeeklyPlanApprovalResponse,
  WeeklyPlanReleaseDetail,
  WeeklyPlanReleaseInput,
  WeeklyPlanReleaseResponse,
  WeeklyPlanScheduleInput,
} from '../types'
import type {
  WeeklyPlanProgressResponse,
  WeeklyPlanProgressSummary,
  WeeklyPlanProgressRow,
  WeeklyPlanProgressQueueItem,
} from './weeklyPlanProgressView'

export async function listWeeklyPlans(params?: {
  status?: string
  search?: string
  page?: number
  take?: number
}): Promise<WeeklyPlanListResponse> {
  const search = new URLSearchParams()
  if (params?.status) search.set('status', params.status)
  if (params?.search) search.set('search', params.search)
  if (params?.page) search.set('page', String(params.page))
  if (params?.take) search.set('take', String(params.take))
  return api.get<WeeklyPlanListResponse>(`/weekly-plan?${search.toString()}`)
}

export async function getWeeklyPlan(id: string): Promise<WeeklyProductionPlan> {
  return api.get<WeeklyProductionPlan>(`/weekly-plan/${id}`)
}

export async function getWeeklyPlanProgress(id: string): Promise<WeeklyPlanProgressResponse> {
  return api.get<WeeklyPlanProgressResponse>(`/weekly-plan/${id}/progress`)
}

export type WeeklyPlanHistoryScalar = string | number | boolean | null

export interface WeeklyPlanHistoryEvent {
  id: string
  planId: string
  revision: number
  action: string
  occurredAt: string
  actorId: string | null
  actorName: string
  changes: {
    summary: Record<string, WeeklyPlanHistoryScalar>
    fields: Array<{
      field: string
      before: WeeklyPlanHistoryScalar
      after: WeeklyPlanHistoryScalar
    }>
  }
}

export interface WeeklyPlanHistoryResponse {
  items: WeeklyPlanHistoryEvent[]
  page: number
  take: number
  total: number
}

export interface WeeklyPlanEligibleOperator {
  id: string
  name: string
}

export interface WeeklyPlanEligibleOperatorsResponse {
  items: Array<{
    partNumber: string
    operators: WeeklyPlanEligibleOperator[]
  }>
}

export async function getWeeklyPlanHistory(
  id: string,
  page = 1,
  take = 20,
): Promise<WeeklyPlanHistoryResponse> {
  return api.get<WeeklyPlanHistoryResponse>(
    `/weekly-plan/${encodeURIComponent(id)}/history?page=${page}&take=${take}`,
  )
}

export async function getWeeklyPlanEligibleOperators(
  id: string,
): Promise<WeeklyPlanEligibleOperatorsResponse> {
  return api.get<WeeklyPlanEligibleOperatorsResponse>(
    `/weekly-plan/${encodeURIComponent(id)}/eligible-operators`,
  )
}

export async function createWeeklyPlan(input: WeeklyPlanCreateInput): Promise<WeeklyProductionPlan> {
  return api.post<WeeklyProductionPlan>('/weekly-plan', input)
}

export interface WeeklyPlanOperationsStatus {
  operationsEnabled: boolean
}

export interface WeeklyPlanScheduledCreateResponse {
  ok: true
  replayed: boolean
  plan: WeeklyProductionPlan
  schedule: WeeklyPlanReleaseResponse
}

export interface WeeklyPlanScheduledEditResponse {
  ok: true
  plan: WeeklyProductionPlan
  createdQueueItems: number
  archivedQueueItems: number
}

export type WeeklyPlanScheduledEditInput = WeeklyPlanUpdateInput & {
  previewFingerprint: string
}

export async function getWeeklyPlanOperationsStatus(): Promise<WeeklyPlanOperationsStatus> {
  return api.get<WeeklyPlanOperationsStatus>('/weekly-plan/operations-status')
}

export async function createAndScheduleWeeklyPlan(
  input: WeeklyPlanCreateInput,
  requestId: string,
): Promise<WeeklyPlanScheduledCreateResponse> {
  return api.post<WeeklyPlanScheduledCreateResponse>('/weekly-plan/scheduled', { ...input, requestId })
}

export async function previewScheduledWeeklyPlanEdit(
  id: string,
  input: WeeklyPlanUpdateInput,
): Promise<WeeklyPlanCalculateResponse> {
  return api.post<WeeklyPlanCalculateResponse>(
    `/weekly-plan/${encodeURIComponent(id)}/edit-preview`,
    input,
  )
}

export async function updateScheduledWeeklyPlan(
  id: string,
  input: WeeklyPlanScheduledEditInput,
): Promise<WeeklyPlanScheduledEditResponse> {
  return api.patch<WeeklyPlanScheduledEditResponse>(
    `/weekly-plan/${encodeURIComponent(id)}/scheduled`,
    input,
  )
}

export async function updateWeeklyPlan(id: string, input: WeeklyPlanUpdateInput): Promise<WeeklyProductionPlan> {
  return api.patch<WeeklyProductionPlan>(`/weekly-plan/${id}`, input)
}

export function isWeeklyPlanRevisionConflict(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409 || !error.details || typeof error.details !== 'object') {
    return false
  }
  return Reflect.get(error.details, 'code') === 'WEEKLY_PLAN_REVISION_CONFLICT'
}

export async function cancelWeeklyPlan(id: string, input: WeeklyPlanCancelInput = {}): Promise<WeeklyProductionPlan> {
  return api.post<WeeklyProductionPlan>(`/weekly-plan/${id}/cancel`, input)
}

export interface WeeklyPlanCancelItemsInput {
  targetShift: 1 | 2
  queueItemIds?: string[]
  reason?: string
}

export interface WeeklyPlanCancelItemsCancelled {
  id: string
  partNumber: string
  productionDate: string
  pcs: number
}

export interface WeeklyPlanCancelItemsPreserved {
  id: string
  partNumber: string
  productionDate: string
  reason: string
}

export interface WeeklyPlanCancelItemsResponse {
  planId: string
  targetShift: 1 | 2
  cancelled: WeeklyPlanCancelItemsCancelled[]
  preserved: WeeklyPlanCancelItemsPreserved[]
  progress: WeeklyPlanProgressResponse
}

export async function cancelWeeklyPlanItems(
  id: string,
  input: WeeklyPlanCancelItemsInput,
): Promise<WeeklyPlanCancelItemsResponse> {
  return api.post<WeeklyPlanCancelItemsResponse>(
    `/weekly-plan/${encodeURIComponent(id)}/cancel-items`,
    input,
  )
}

export async function deleteWeeklyPlan(id: string): Promise<void> {
  return api.delete<void>(`/weekly-plan/${encodeURIComponent(id)}`)
}

export interface WeeklyPlanCalculateOptions {
  /** Include remainder PCS as partial Kanban units. */
  allowPartialBoxes?: boolean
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
  if (options.allowPartialBoxes) search.set('allowPartialBoxes', '1')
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

// Approval. Admin only (backend requireRole). The reason is mandatory on the
// backend when the plan has overload (min 10 chars) — the UI validates that
// before sending, but the backend stays the source of truth.
export async function approveWeeklyPlan(
  id: string,
  input: WeeklyPlanApprovalInput = {},
): Promise<WeeklyPlanApprovalResponse> {
  return api.post<WeeklyPlanApprovalResponse>(`/weekly-plan/${id}/approve`, input)
}

// Production release. Admin only. releaseReason is required (min 5 chars).
// Release quantity = plannedQtyPcs per day; backlog is never queued.
// releaseKey is optional and makes a retry idempotent. queuePrefix is the
// legacy alias; send one stable key and reuse it on retry.
export async function releaseWeeklyPlanToQueue(
  id: string,
  input: WeeklyPlanReleaseInput,
): Promise<WeeklyPlanReleaseResponse> {
  return api.post<WeeklyPlanReleaseResponse>(`/weekly-plan/${id}/release`, input)
}

export async function scheduleWeeklyPlanToQueue(
  id: string,
  input: WeeklyPlanScheduleInput,
): Promise<WeeklyPlanReleaseResponse> {
  return api.post<WeeklyPlanReleaseResponse>(`/weekly-plan/${id}/schedule`, input)
}

// 400 = blockers/invalid input, 403 = non-admin, 409 = duplicate in the future.
// 500 / network (0) → fallback message (not raw backend text).
export function describeApprovalError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400 || error.status === 403) return error.message
    if (error.status === 409) {
      return 'Rencana sudah disetujui sebelumnya. Muat ulang data rencana.'
    }
    // 500, 0 (network), etc. → fallback, not raw message
    return 'Gagal menyetujui rencana produksi.'
  }
  return 'Gagal menyetujui rencana produksi.'
}

// 400 = blockers/invalid input, 403 = plan not approved yet (backend) or
// non-admin. 409 = plan already released under a different releaseKey (A-09).
// 500 / network (0) → fallback message (not raw backend text).
export function describeReleaseError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400 || error.status === 403) return error.message
    if (error.status === 409) {
      return 'Rilis sudah pernah dilakukan untuk rencana ini. Muat ulang data rencana.'
    }
    // 500, 0 (network), etc. → fallback, not raw message
    return 'Gagal merilis rencana produksi.'
  }
  return 'Gagal merilis rencana produksi.'
}

export function describeScheduleError(error: unknown): string {
  if (error instanceof ApiError && error.status === 409 && error.details && typeof error.details === 'object') {
    const code = Reflect.get(error.details, 'code')
    if (code === 'WEEKLY_PLAN_PREVIEW_STALE') {
      return 'Data produksi berubah. Hitung ulang sebelum menjadwalkan.'
    }
    if (code === 'WEEKLY_PLAN_REVISION_CONFLICT') {
      return 'Rencana berubah sejak preview. Muat ulang lalu hitung ulang sebelum menjadwalkan.'
    }
    if (code === 'WEEKLY_PLAN_SCHEDULE_CONFLICT') {
      return 'Jadwal bentrok dengan pekerjaan PN, tanggal, dan shift yang sudah terbit.'
    }
    if (code === 'WEEKLY_PLAN_SCHEDULE_EDIT_CONFLICT') {
      return 'Jadwal memuat pekerjaan yang sudah dimulai atau diproses cetak. Koreksi jumlah atau tanggal lalu preview ulang.'
    }
    if (code === 'WEEKLY_PLAN_EDIT_SCOPE_INVALID') {
      return 'Hanya jadwal Assy Robot G yang masih aktif yang dapat diedit.'
    }
    if (code === 'STAGE4_NOT_READY') {
      return 'Prasyarat produksi berubah. Hitung ulang dan periksa ringkasan kesiapan.'
    }
  }
  return describeApiError(error, 'Gagal menyimpan dan menjadwalkan rencana.')
}

export { ApiError, describeApiError }
export type {
  WeeklyProductionPlan,
  WeeklyPlanListResponse,
  WeeklyPlanCreateInput,
  WeeklyPlanUpdateInput,
  WeeklyPlanCancelInput,
  WeeklyPlanStatus,
  WeeklyPlanCalculateResponse,
  WeeklyPlanApprovalInput,
  WeeklyPlanApprovalResponse,
  WeeklyPlanReleaseDetail,
  WeeklyPlanReleaseInput,
  WeeklyPlanReleaseResponse,
  WeeklyPlanScheduleInput,
  WeeklyPlanProgressResponse,
  WeeklyPlanProgressSummary,
  WeeklyPlanProgressRow,
  WeeklyPlanProgressQueueItem,
}
