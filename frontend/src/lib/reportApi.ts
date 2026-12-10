import { api } from './api'

export interface ProductionReportRecord {
  id: string
  date: string
  partNumber: string
  type: string
  process: string
  shift: number
  ok: number
  ng: number
  operator: string
  time: string
  line: string
}

export interface ProductionReportResponse {
  records: ProductionReportRecord[]
  summary: { ok: number; ng: number }
}

export interface NgReportRecord {
  id: string
  date: string
  partNumber: string
  type: string
  shift: number
  ng: number
  operator: string
  time: string
  line: string
}

export interface NgReportResponse {
  records: NgReportRecord[]
  pareto: Array<{ partNumber: string; ng: number }>
}

export interface MaterialUsageRow {
  partNumber: string
  plannedPcs: number
  requestedPcs: number
  consumedPcs: number
  returnedPcs: number
  netPcs: number
}

export interface ReportRange {
  from?: string
  to?: string
  line?: string
  partNumber?: string
}

function query(range: ReportRange): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(range)) {
    if (typeof value === 'string' && value) params.set(key, value)
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function getProductionReport(range: ReportRange): Promise<ProductionReportResponse> {
  return api.get<ProductionReportResponse>(`/report/production${query(range)}`)
}

export function getNgReport(range: ReportRange): Promise<NgReportResponse> {
  return api.get<NgReportResponse>(`/report/ng${query(range)}`)
}

export function getMaterialUsage(range: ReportRange): Promise<MaterialUsageRow[]> {
  return api.get<MaterialUsageRow[]>(`/report/material-usage${query(range)}`)
}
