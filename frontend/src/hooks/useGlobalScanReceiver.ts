import { useCallback, useEffect, useRef, useState } from 'react'
import { describeApiError } from '../lib/api'
import { scanKanban } from '../lib/inventoryApi'
import { createScanDedupe } from '../lib/scanDedupe'
import { createHidScanner } from '../lib/scannerHid'

export interface ScanFeedback {
  tone: 'success' | 'danger'
  message: string
}

interface ScanSnapshot {
  restore(): void
}

export function useGlobalScanReceiver(): {
  feedback: ScanFeedback | null
  clearFeedback(): void
} {
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null)
  const busyRef = useRef(false)
  const dedupeRef = useRef(createScanDedupe())
  const snapshotRef = useRef<ScanSnapshot | null>(null)

  const clearFeedback = useCallback(() => setFeedback(null), [])

  const captureSnapshot = useCallback(() => {
    const active = document.activeElement
    if (!(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) {
      snapshotRef.current = null
      return
    }
    const { value, selectionStart, selectionEnd } = active
    snapshotRef.current = {
      restore() {
        active.value = value
        if (selectionStart !== null && selectionEnd !== null) {
          active.setSelectionRange(selectionStart, selectionEnd)
        }
      },
    }
  }, [])

  const restoreSnapshot = useCallback(() => {
    snapshotRef.current?.restore()
    snapshotRef.current = null
  }, [])

  const handleScan = useCallback(async (raw: string) => {
    const dedupe = dedupeRef.current
    if (busyRef.current || dedupe.shouldIgnore(raw)) return
    busyRef.current = true
    setFeedback(null)
    try {
      const result = await scanKanban({ code: raw })
      const destination =
        result.destination === 'supplier'
          ? 'antrian supplier'
          : result.destination === 'assy'
            ? 'Antrian Assy'
            : 'Antrian Sub Assy'
      const label = result.request.line ? ` · ${result.request.line}` : ''
      setFeedback({
        tone: 'success',
        message: `${result.request.partNumber}${label} masuk ${destination} via ${result.device} (${result.request.code}).`,
      })
    } catch (error) {
      setFeedback({
        tone: 'danger',
        message: describeApiError(error, 'Scan kanban gagal disimpan.'),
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
      onCandidateStart: captureSnapshot,
      onCandidateEnd: restoreSnapshot,
    })
    const onKeyDown = (event: KeyboardEvent) => scanner.handleKeyDown(event)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      scanner.reset()
    }
  }, [captureSnapshot, handleScan, restoreSnapshot])

  return { feedback, clearFeedback }
}
