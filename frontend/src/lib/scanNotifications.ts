export interface ScanNotificationDetail {
  destination?: string
  partNumber?: string
  requestCode?: string
  queueItemId?: string
  source?: string
  line?: string | null
  sourceShift?: number | null
  targetShift?: number | null
  collectDate?: string | null
  targetDate?: string | null
  at?: string
}

export interface ScanNotification {
  id: string
  title: string
  body: string
  at: string
}

export const MAX_SCAN_NOTIFICATIONS = 50

export function canShowScanNotification(role: string | undefined): boolean {
  return role === 'admin' || role === 'leader'
}

/** Only stable identifiers count. A part number alone is never a dedupe key. */
export function scanNotificationId(detail: ScanNotificationDetail): string | null {
  if (detail.requestCode) return `scan:${detail.requestCode}`
  if (detail.queueItemId) return `scan:${detail.queueItemId}`
  return null
}

export function describeScanNotification(detail: ScanNotificationDetail): string | null {
  if (detail.destination === 'supplier') {
    return `PN ${detail.partNumber ?? '-'} masuk antrean Supplier`
  }
  if (detail.destination === 'assy' || detail.destination === 'sub-assy') {
    const parts = [`PN ${detail.partNumber ?? '-'}`]
    if (detail.line) parts.push(detail.line)
    if (detail.sourceShift && detail.targetShift) {
      parts.push(`Scan Shift ${detail.sourceShift} → Produksi Shift ${detail.targetShift}`)
    } else if (detail.targetShift) {
      parts.push(`Produksi Shift ${detail.targetShift}`)
    }
    const date = detail.collectDate ?? detail.targetDate
    if (date) parts.push(date.slice(0, 10))
    return parts.join(' · ')
  }
  return null
}

export function toScanNotification(detail: ScanNotificationDetail): ScanNotification | null {
  const id = scanNotificationId(detail)
  const body = describeScanNotification(detail)
  if (!id || !body) return null
  return {
    id,
    title: detail.destination === 'supplier' ? 'Supply baru' : 'Collect baru',
    body,
    at: detail.at ?? new Date().toISOString(),
  }
}

/** Newest first, deduped by stable id, capped so local storage stays small. */
export function mergeScanNotification(
  list: ScanNotification[],
  detail: ScanNotificationDetail,
): ScanNotification[] {
  const next = toScanNotification(detail)
  if (!next) return list
  return [next, ...list.filter((item) => item.id !== next.id)].slice(0, MAX_SCAN_NOTIFICATIONS)
}
