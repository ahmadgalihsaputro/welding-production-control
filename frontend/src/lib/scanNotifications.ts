export interface ScanNotificationDetail {
  destination?: string
  partNumber?: string
  requestCode?: string
  source?: string
  line?: string | null
  targetShift?: number | null
  at?: string
}

export function canShowScanNotification(role: string | undefined): boolean {
  return role === 'admin' || role === 'leader'
}

export function scanNotificationId(detail: ScanNotificationDetail): string | null {
  if (detail.requestCode) return detail.requestCode
  if (detail.partNumber || detail.destination) {
    return `${detail.partNumber ?? ''}:${detail.destination ?? ''}:${detail.targetShift ?? ''}`
  }
  return null
}

export function describeScanNotification(detail: ScanNotificationDetail): string | null {
  if (detail.destination === 'supplier') {
    return `Supply baru: PN ${detail.partNumber ?? '-'} masuk antrean Supplier`
  }
  if (detail.destination === 'assy' || detail.destination === 'sub-assy') {
    const linePart = detail.line ? ` · ${detail.line}` : ''
    const shiftPart = detail.targetShift ? ` · Target Shift ${detail.targetShift}` : ''
    return `Collect baru: PN ${detail.partNumber ?? '-'}${linePart}${shiftPart}`
  }
  return null
}

export function mergeScanNotifications(messages: string[]): string | null {
  if (messages.length === 0) return null
  if (messages.length === 1) return messages[0]
  return `${messages.length} scan baru masuk antrean`
}
