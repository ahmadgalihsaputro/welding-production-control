import { api } from './api'

export interface StockStorePoint {
  name: string
  actual: number
  max: number
  over: boolean
}

export interface DashboardProductionProgress {
  line: string
  productionDate: string
  shift: 1 | 2
  hours: string[]
  progress: Array<{
    name: string
    actual: number
    target: number
    values: number[]
  }>
  queue: { assy: number; subAssy: number }
  stockAlerts: number
  stockStore: {
    assy: StockStorePoint[]
    subAssy: StockStorePoint[]
  }
}

export function getDashboardProductionProgress(line: string) {
  return api.get<DashboardProductionProgress>(`/dashboard/production-progress?line=${encodeURIComponent(line)}`)
}
