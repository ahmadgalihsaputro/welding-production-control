import type { QueueItem } from '../types'

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000

export function isCurrentQueueRefreshRequest(requestId: number, currentRequestId: number): boolean {
  return requestId === currentRequestId
}

export function nextJakartaShiftBoundary(now: Date): Date {
  const jakartaNow = new Date(now.getTime() + JAKARTA_OFFSET_MS)
  const minuteOfDay = jakartaNow.getUTCHours() * 60 + jakartaNow.getUTCMinutes()
  const nextDay = minuteOfDay >= 20 * 60 + 30 ? 1 : 0
  const boundaryHour = minuteOfDay < 7 * 60 + 30 || nextDay ? 7 : 20

  return new Date(Date.UTC(
    jakartaNow.getUTCFullYear(),
    jakartaNow.getUTCMonth(),
    jakartaNow.getUTCDate() + nextDay,
    boundaryHour,
    30,
  ) - JAKARTA_OFFSET_MS)
}

export function hideActiveScheduledQueueItems(items: QueueItem[]): QueueItem[] {
  return items.filter((item) => item.scheduleState !== 'active')
}
