export interface ScannerKeyTrace {
  id: number
  at: number
  key: string
  gapMs: number | null
  decision: 'buffered' | 'ignored' | 'aborted' | 'scan'
  reason: string
  bufferLength: number
}

export interface ScannerApiTrace {
  at: number
  ok: boolean
  message: string
}

export interface ScannerDiagnosticsSnapshot {
  keys: ScannerKeyTrace[]
  lastApi: ScannerApiTrace | null
  captured: string | null
}

const KEY_LIMIT = 40
let seq = 0
let captured: string | null = null
let lastApi: ScannerApiTrace | null = null
let keys: ScannerKeyTrace[] = []
let snapshot: ScannerDiagnosticsSnapshot = { keys, lastApi, captured }
const listeners = new Set<() => void>()

function publish(): void {
  snapshot = { keys, lastApi, captured }
  for (const listener of listeners) listener()
}

export function recordScannerKey(trace: Omit<ScannerKeyTrace, 'id' | 'at'>): void {
  keys = [{ ...trace, id: (seq += 1), at: Date.now() }, ...keys].slice(0, KEY_LIMIT)
  publish()
}

export function recordScannerCapture(code: string): void {
  captured = code
  publish()
}

export function recordScannerApi(result: { ok: boolean; message: string }): void {
  lastApi = { at: Date.now(), ...result }
  publish()
}

export function clearScannerDiagnostics(): void {
  keys = []
  lastApi = null
  captured = null
  publish()
}

export function subscribeScannerDiagnostics(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getScannerDiagnostics(): ScannerDiagnosticsSnapshot {
  return snapshot
}
