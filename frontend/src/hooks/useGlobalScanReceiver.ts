import { useCallback, useEffect, useRef, useState } from 'react'
import { describeApiError } from '../lib/api'
import { scanKanban } from '../lib/inventoryApi'
import { describeScanError } from '../lib/scanFeedback'
import { createHidScanner } from '../lib/scannerHid'
import { captureInputSnapshot, type InputSnapshot } from '../lib/scannerInputSnapshot'
import { recordScannerApi, recordScannerCapture, recordScannerKey } from '../lib/scannerDiagnostics'

export interface ScanFeedback {
  tone: 'success' | 'danger'
  message: string
}

export function useGlobalScanReceiver(): {
  feedback: ScanFeedback | null
  clearFeedback(): void
} {
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null)
  const snapshotRef = useRef<InputSnapshot | null>(null)

  const clearFeedback = useCallback(() => setFeedback(null), [])

  const finishSnapshot = useCallback((committed: boolean) => {
    if (committed) snapshotRef.current?.restore()
    snapshotRef.current = null
  }, [])

  const handleScan = useCallback(async (raw: string) => {
    // Each scan is its own transaction. Never drop a scan because another one
    // is in flight or because the same part number was scanned moments ago.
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
      const message = `${result.request.partNumber}${label} masuk ${destination} via ${result.device} (${result.request.code}).`
      recordScannerApi({ ok: true, message })
      setFeedback({
        tone: 'success',
        message,
      })
    } catch (error) {
      const fallback = describeApiError(error, 'Scan kanban gagal disimpan.')
      const message = describeScanError(error, fallback)
      recordScannerApi({ ok: false, message })
      setFeedback({
        tone: 'danger',
        message,
      })
    }
  }, [])

  useEffect(() => {
    const scanner = createHidScanner({
      onScan(raw) {
        recordScannerCapture(raw)
        void handleScan(raw)
      },
      onCandidateStart() {
        snapshotRef.current = captureInputSnapshot(document.activeElement)
      },
      onCandidateEnd: finishSnapshot,
      onDebug(event) {
        const active = document.activeElement
        // Never mirror keystrokes typed into a password field into diagnostics.
        if (active instanceof HTMLInputElement && active.type === 'password') return
        recordScannerKey({
          key: event.key,
          gapMs: event.gapMs,
          decision: event.decision,
          reason: event.reason ?? '',
          bufferLength: event.buffer.length,
        })
      },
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
