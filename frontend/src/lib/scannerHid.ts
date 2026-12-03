export interface HidScanKeyEvent {
  key: string
  isComposing?: boolean
  keyCode?: number
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
  repeat?: boolean
  preventDefault(): void
  stopPropagation(): void
}

export interface HidScanDebugEvent {
  key: string
  gapMs: number | null
  buffer: string
  decision: 'buffered' | 'ignored' | 'aborted' | 'scan'
  reason?: string
}

export interface HidScannerOptions {
  onScan(code: string): void
  onCandidateStart(): void
  onCandidateEnd(committed: boolean): void
  onDebug?(event: HidScanDebugEvent): void
  now?(): number
}

export interface HidScanner {
  handleKeyDown(event: HidScanKeyEvent): void
  reset(): void
}

export const SCAN_PREFIX_PATTERN = /^(SCN-[A-Z0-9-]+)\s*\|/
export const SCAN_TERMINATOR = 'Enter'
export const HID_INTER_KEY_MS = 40
// Keyboard-emulation apps on Android (Code To PC) type slower than a real HID
// scanner and wrap shifted characters in Shift keydowns. A pairing prefix is not
// something a person types by accident, so it gets a wider timing budget.
export const HID_PREFIX_INTER_KEY_MS = 300
export const HID_IDLE_RESET_MS = 150
export const HID_MIN_CODE_LENGTH = 8
export const HID_MAX_CODE_LENGTH = 2048

const JSON_START = '{"'
const JSON_PATTERN = /^\{[\s\S]*\}$/
const prefixLead = /^SCN-[A-Z0-9-]*\s*$/
const prefixWithPayload = /^SCN-[A-Z0-9-]+\s*\|/
// Kanban QR is a plain part number. Keep the charset tight so ordinary typing
// cannot masquerade as a scanner burst.
const PLAIN_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._/-]*$/i

function isViable(buffer: string): boolean {
  return (
    'SCN-'.startsWith(buffer) ||
    prefixLead.test(buffer) ||
    prefixWithPayload.test(buffer) ||
    JSON_START.startsWith(buffer) ||
    buffer.startsWith(JSON_START) ||
    PLAIN_CODE_PATTERN.test(buffer)
  )
}

export function createHidScanner(options: HidScannerOptions): HidScanner {
  const now = options.now ?? (() => Date.now())
  let buffer = ''
  let provisional = false
  let committed = false
  let lastAt: number | null = null
  let suppressEnterUntil: number | null = null

  function clear(): void {
    buffer = ''
    provisional = false
    committed = false
    lastAt = null
    suppressEnterUntil = null
  }

  function abort(): void {
    const hadSnapshot = provisional
    clear()
    if (hadSnapshot) options.onCandidateEnd(false)
  }

  function commitPrefix(): void {
    provisional = false
    committed = true
    options.onCandidateEnd(true)
  }

  function emit(
    decision: HidScanDebugEvent['decision'],
    key: string,
    gapMs: number | null,
    reason?: string,
  ): void {
    options.onDebug?.({ key, gapMs, buffer, decision, ...(reason ? { reason } : {}) })
  }

  function isPrefixBurst(value: string): boolean {
    return value.startsWith('SCN-') || ('SCN-'.startsWith(value) && value.length > 0)
  }

  return {
    handleKeyDown(event) {
      const current = now()
      const gap = lastAt === null ? null : current - lastAt
      const budget = isPrefixBurst(buffer) ? HID_PREFIX_INTER_KEY_MS : HID_INTER_KEY_MS

      if (event.isComposing === true || event.keyCode === 229) {
        emit('ignored', event.key, gap, 'komposisi IME')
        if (provisional || committed) abort()
        return
      }
      if (event.ctrlKey || event.altKey || event.metaKey) {
        emit('aborted', event.key, gap, 'tombol modifier Ctrl/Alt/Meta (paste, shortcut)')
        if (provisional || committed) abort()
        return
      }
      // Some Android keyboard emulators press Shift around every uppercase or
      // shifted character. Shift is part of the payload, not a shortcut.
      if (event.key === 'Shift') {
        emit('ignored', event.key, gap)
        return
      }

      if (event.key === SCAN_TERMINATOR && suppressEnterUntil !== null) {
        if (event.repeat === true || current <= suppressEnterUntil) {
          event.preventDefault()
          event.stopPropagation()
          emit('ignored', event.key, gap, 'Enter berulang setelah scan')
          return
        }
        suppressEnterUntil = null
      }

      const prefixMode = buffer.startsWith('SCN-')
      const terminator = event.key === SCAN_TERMINATOR || (prefixMode && event.key === 'Tab')
      if (lastAt !== null && gap !== null && gap > budget) {
        emit('aborted', event.key, gap, `jeda ${gap} ms melebihi batas ${budget} ms`)
        abort()
      }

      if (terminator) {
        const inTime = lastAt === null || (gap !== null && gap <= budget)
        if (
          inTime &&
          (SCAN_PREFIX_PATTERN.test(buffer) ||
            (buffer.startsWith(JSON_START) && JSON_PATTERN.test(buffer)) ||
            PLAIN_CODE_PATTERN.test(buffer)) &&
          buffer.length >= HID_MIN_CODE_LENGTH
        ) {
          event.preventDefault()
          event.stopPropagation()
          const code = buffer
          emit('scan', event.key, gap, `kode ${code.length} karakter`)
          clear()
          suppressEnterUntil = current + HID_IDLE_RESET_MS
          options.onScan(code)
          return
        }
        emit('aborted', event.key, gap, `terminator ${event.key} tanpa kode valid`)
        abort()
        return
      }

      if (event.key.length !== 1) {
        emit('aborted', event.key, gap, 'tombol bukan karakter')
        if (provisional || committed) abort()
        return
      }

      const next = buffer + event.key
      if (!isViable(next)) {
        emit('aborted', event.key, gap, 'karakter tidak mungkin jadi bagian kode')
        abort()
        lastAt = current
        return
      }

      buffer = next
      lastAt = current
      // A scanner burst must not leak into focused inputs or global shortcuts.
      if (gap !== null && (gap <= budget || isPrefixBurst(buffer) || prefixMode)) {
        event.preventDefault()
        event.stopPropagation()
      }
      if (!provisional && !committed) {
        suppressEnterUntil = null
        provisional = true
        options.onCandidateStart()
      }
      if (next === 'SCN-' || next === JSON_START) commitPrefix()
      if (committed) event.preventDefault()
      emit('buffered', event.key, gap, `buffer ${buffer.length} karakter`)
      if (buffer.length > HID_MAX_CODE_LENGTH) abort()
    },
    reset: clear,
  }
}
