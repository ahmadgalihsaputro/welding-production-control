import { useCallback, useEffect, useRef, useState } from 'react'
import { describeApiError } from '../lib/api'
import { scanKanban } from '../lib/inventoryApi'
import { createScanDedupe } from '../lib/scanDedupe'
import { describeScanError } from '../lib/scanFeedback'
import { createHidScanner } from '../lib/scannerHid'
import { captureInputSnapshot, type InputSnapshot } from '../lib/scannerInputSnapshot'

export interface ScanFeedback {
  tone: 'success' | 'danger'
  message: string
}

export function useGlobalScanReceiver(): {
  feedback: ScanFeedback | null
  clearFeedback(): void
} {
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null)
  const busyRef = useRef(false)
  const dedupeRef = useRef(createScanDedupe())
  const snapshotRef = useRef<InputSnapshot | null>(null)

  const clearFeedback = useCallback(() => setFeedback(null), [])

  const finishSnapshot = useCallback((committed: boolean) => {
    if (committed) snapshotRef.current?.restore()
    snapshotRef.current = null
  }, [])

  const handleScan = useCallback(async (raw: string) => {
    const dedupe = dedupeRef.current
    if (busyRef.current || dedupe.shouldIgnore(raw)) return
    busyRef.current = true
    setFeedback(null)
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `hid-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const result = await scanKanban({ code: raw, source: 'hid', idempotencyKey })
      const destination =
        result.destination === 'supplier'
          ? 'antrian supplier'
          : result.destination === 'assy'
            ? 'Antrian Assy'
            : result.destination === 'sub-assy'
              ? 'Antrian Sub Assy'
              : 'Antrian Produksi'
      const label = result.request.line ? ` · ${result.request.line}` : ''
      setFeedback({
        tone: 'success',
        message: `${result.request.partNumber}${label} masuk ${destination} via ${result.device} (${result.request.code}).`,
      })
    } catch (error) {
      const fallback = describeApiError(error, 'Scan kanban gagal disimpan.')
      setFeedback({
        tone: 'danger',
        message: describeScanError(error, fallback),
      })
    } finally {
      busyRef.current = false
    }
  }, [])

  useEffect(() => {
    const scanner = createHidScanner({
      onScan(raw) {
        void handleScan(raw)
      },
      onCandidateStart() {
        snapshotRef.current = captureInputSnapshot(document.activeElement)
      },
      onCandidateEnd: finishSnapshot,
    })
    const onKeyDown = (event: KeyboardEvent) => scanner.handleKeyDown(event)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      scanner.reset()
    }
  }, [finishSnapshot, handleScan])

  return { feedback, clearFeedback }
}
