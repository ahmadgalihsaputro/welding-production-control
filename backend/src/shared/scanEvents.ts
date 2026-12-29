import { EventEmitter } from 'node:events'
import type { ScanSource } from './scanPrincipal.js'

export type ScanEventSource = ScanSource | 'snapshot'

export interface ScanEvent {
  destination: 'supplier' | 'assy' | 'sub-assy' | 'part'
  partNumber: string
  requestCode: string
  source: ScanEventSource
  at: string
  queueItemId?: string
  planStatus?: string
  sourceShift?: number | null
  targetShift?: number | null
  collectDate?: string
  line?: string | null
}

type ScanEventListener = (event: ScanEvent) => void

class ScanEventBus extends EventEmitter {
  subscribe(listener: ScanEventListener): () => void {
    this.on('scan', listener)
    return () => {
      this.off('scan', listener)
    }
  }

  publish(event: ScanEvent): void {
    // Iterate a snapshot; a throwing listener must not block other listeners.
    const listeners = this.listeners('scan') as ScanEventListener[]
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // A throwing listener is isolated; delivery continues.
      }
    }
  }
}

export function createScanEventBus(): ScanEventBus {
  const bus = new ScanEventBus()
  bus.setMaxListeners(1000)
  return bus
}

export const scanEventBus = createScanEventBus()

export function publishScanEvent(event: ScanEvent): void {
  try {
    scanEventBus.publish(event)
  } catch {
    // A throwing listener must not turn a committed scan into HTTP 500.
  }
}

export type QueueEventKind = 'created' | 'updated' | 'printed' | 'completed' | 'deleted'
export type QueueEventCategory = 'Assy' | 'Sub_Assy' | 'Supplier' | 'Part'

export interface QueueEvent {
  kind: QueueEventKind
  id: string
  queueType: QueueEventCategory
  partNumber: string
  line: string | null
  targetShift?: number | null
  targetDate?: string | null
  at: string
}

type QueueEventListener = (event: QueueEvent) => void

class QueueEventBus extends EventEmitter {
  subscribe(listener: QueueEventListener): () => void {
    this.on('queue', listener)
    return () => {
      this.off('queue', listener)
    }
  }

  publish(event: QueueEvent): void {
    const listeners = this.listeners('queue') as QueueEventListener[]
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // A throwing listener must not block other listeners.
      }
    }
  }
}

export function queueEventCategory(type: string): QueueEventCategory {
  if (type === 'Assy') return 'Assy'
  if (type === 'Sub_Assy') return 'Sub_Assy'
  if (type === 'Supplier') return 'Supplier'
  return 'Part'
}

export function createQueueEventBus(): QueueEventBus {
  const bus = new QueueEventBus()
  bus.setMaxListeners(1000)
  return bus
}

export const queueEventBus = createQueueEventBus()

export function publishQueueEvent(event: QueueEvent): void {
  try {
    queueEventBus.publish(event)
  } catch {
    // A throwing listener must not turn a committed transaction into HTTP 500.
  }
}

export interface QueueEventItemInput {
  id: string
  partNumber: string
  line: string | null
  type: string
  targetShift: number | null
  productionDate?: Date | string | null
  collectDate?: Date | string | null
}

function queueEventDate(value: Date | string | null | undefined): string | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

export function publishQueueEventsForItems(kind: QueueEventKind, items: QueueEventItemInput[]): void {
  const at = new Date().toISOString()
  for (const item of items) {
    publishQueueEvent({
      kind,
      id: item.id,
      queueType: queueEventCategory(item.type),
      partNumber: item.partNumber,
      line: item.line,
      targetShift: item.targetShift,
      targetDate: queueEventDate(item.productionDate ?? item.collectDate),
      at,
    })
  }
}

/** Scan notices are an Admin/Leader surface only; other roles use queue events. */
export function canReceiveScanEvent(role: string): boolean {
  return role === 'admin' || role === 'leader'
}

export function canReceiveQueueEvent(
  user: { role: string; line: string; areas: Array<{ line: string; type: string; partNumbers: string[] }> },
  event: Pick<QueueEvent, 'queueType' | 'line' | 'partNumber'>,
): boolean {
  if (user.role === 'admin' || user.role === 'management') return true
  if (user.role === 'leader') {
    return event.line === null || event.line === user.line
  }
  if (user.role !== 'operator_assy' && user.role !== 'operator_sub_assy' && user.role !== 'operator_both') {
    return false
  }
  if (event.queueType === 'Supplier' || event.queueType === 'Part') return false
  return user.areas.some((area) => {
    if (area.line !== event.line || area.type !== event.queueType) return false
    if (user.role === 'operator_assy' && event.queueType !== 'Assy') return false
    if (user.role === 'operator_sub_assy' && event.queueType !== 'Sub_Assy') return false
    return area.partNumbers.length === 0 || area.partNumbers.includes(event.partNumber)
  })
}

export function encodeSseFrame(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}
