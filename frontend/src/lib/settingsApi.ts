import { api, downloadFile } from './api'
import type { LabelLayout } from './kanbanLabelLayout'
import type { LabelSize } from './kanbanLabelSize'

export { LABEL_WIDTH_OPTIONS, LABEL_HEIGHT_OPTIONS } from './kanbanLabelSize'
export type { LabelSize } from './kanbanLabelSize'
export type { LabelLayout } from './kanbanLabelLayout'

export type PrintMode = 'a4_4up' | 'thermal_single'

export interface PrintingSettings {
  autoPrint: boolean
  labelSize: LabelSize
  copies: number
  symbology: 'code128' | 'qr' | 'both'
  dpi: '203' | '300'
  printMode: PrintMode
  labelLayout: LabelLayout
}

export function getPrintingSettings() {
  return api.get<PrintingSettings>('/settings/printing')
}

export function savePrintingSettings(settings: PrintingSettings) {
  return api.put<PrintingSettings>('/settings/printing', { value: settings })
}

export interface BackupSettings {
  automatic: boolean
  schedule: string
  retentionDays: number
  lastBackupAt: string | null
}

export interface BackupFile {
  file: string
  size: number
  createdAt: string
}

export function getBackupSettings() {
  return api.get<BackupSettings>('/settings/backup')
}

export function saveBackupSettings(settings: Pick<BackupSettings, 'automatic' | 'schedule' | 'retentionDays'>) {
  return api.put<BackupSettings>('/settings/backup', { value: settings })
}

export function listBackups() {
  return api.get<BackupFile[]>('/settings/backups')
}

export function runBackup() {
  return api.post<BackupFile>('/settings/backup')
}

export function cleanupBackups() {
  return api.post<{ deleted: number; freedBytes: number }>('/settings/backups/cleanup')
}

export function downloadBackup(file: string) {
  return downloadFile(`/settings/backups/${encodeURIComponent(file)}/download`, file)
}

export interface ProductionCalendarConfig {
  workdays: number[]
  holidays: string[]
  collectiveLeave?: string[]
  workingOverrides?: string[]
}

export interface ProductionCalendarSource extends ProductionCalendarConfig {
  source: 'default' | 'configured'
  configuredAt?: string
}

export function getProductionCalendar() {
  return api.get<ProductionCalendarSource>('/settings/production-calendar')
}

export function saveProductionCalendar(calendar: ProductionCalendarConfig) {
  return api.put<ProductionCalendarSource>('/settings/production-calendar', { value: calendar })
}
