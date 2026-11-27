import { EventEmitter } from 'node:events'
import type { ScanSource } from './scanPrincipal.js'

export type ScanEventSource = ScanSource | 'snapshot'

export interface ScanEvent {
  destination: 'supplier' | 'assy' | 'sub-assy'
  partNumber: string
  requestCode: string
  source: ScanEventSource
  at: string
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
    this.emit('scan', event)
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

export function encodeSseFrame(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}
