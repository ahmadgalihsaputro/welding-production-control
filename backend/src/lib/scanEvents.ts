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

export const scanEventBus = new ScanEventBus()
scanEventBus.setMaxListeners(1000)

export function publishScanEvent(event: ScanEvent): void {
  scanEventBus.publish(event)
}
