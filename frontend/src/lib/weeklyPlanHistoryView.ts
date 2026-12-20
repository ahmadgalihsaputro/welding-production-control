import type { WeeklyPlanHistoryEvent } from './weeklyPlanApi'

const dayFormatter = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
})

const timeFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
})

const fieldLabels: Record<string, string> = {
  periodStart: 'Periode mulai',
  periodEnd: 'Periode akhir',
  notes: 'Catatan',
  status: 'Status',
}

const summaryLabels: Record<string, string> = {
  lineCount: 'PN',
  dayCount: 'hari',
  customerCollectQty: 'Qty Collect',
  addedParts: 'PN ditambahkan',
  removedParts: 'PN dihapus',
  changedDays: 'hari berubah',
  days: 'hari',
  units: 'pcs',
  queueItems: 'unit antrean',
  reason: 'Alasan',
  batch: 'Batch',
  approvedOverload: 'Overload disetujui',
}

function showValue(value: string | number | boolean | null): string {
  if (value === null) return '—'
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak'
  if (value === '') return '(kosong)'
  return String(value)
}

export function formatWeeklyPlanHistoryTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : timeFormatter.format(date)
}

export function formatWeeklyPlanHistoryChange(
  change: WeeklyPlanHistoryEvent['changes']['fields'][number],
): string {
  const qtyCollect = /^lines\.(.+)\.days\.(\d{4}-\d{2}-\d{2})\.customerCollectQty$/.exec(change.field)
  if (qtyCollect) {
    const date = new Date(`${qtyCollect[2]}T00:00:00.000Z`)
    return `${qtyCollect[1]} · Qty Collect ${dayFormatter.format(date)}: ${showValue(change.before)} → ${showValue(change.after)} pcs`
  }
  const label = fieldLabels[change.field] ?? change.field
  return `${label}: ${showValue(change.before)} → ${showValue(change.after)}`
}

export function formatWeeklyPlanHistorySummary(summary: WeeklyPlanHistoryEvent['changes']['summary']): string {
  return Object.entries(summary)
    .map(([key, value]) => `${summaryLabels[key] ?? key}: ${showValue(value)}`)
    .join(' · ')
}
