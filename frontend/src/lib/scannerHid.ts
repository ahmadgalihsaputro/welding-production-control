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

export interface HidScannerOptions {
  onScan(code: string): void
  onCandidateStart(): void
  onCandidateEnd(committed: boolean): void
  now?(): number
}

export interface HidScanner {
  handleKeyDown(event: HidScanKeyEvent): void
  reset(): void
}

export const SCAN_PREFIX_PATTERN = /^(SCN-[A-Z0-9-]+)\s*\|/
export const SCAN_TERMINATOR = 'Enter'
export const HID_INTER_KEY_MS = 40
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

  return {
    handleKeyDown(event) {
      if (
        event.isComposing === true ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        if (provisional || committed) abort()
        return
      }

      const current = now()
      if (event.key === SCAN_TERMINATOR && suppressEnterUntil !== null) {
        if (event.repeat === true || current <= suppressEnterUntil) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        suppressEnterUntil = null
      }
      if (lastAt !== null && current - lastAt > HID_IDLE_RESET_MS) abort()

      if (event.key === SCAN_TERMINATOR) {
        const inTime = lastAt === null || current - lastAt <= HID_INTER_KEY_MS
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
          clear()
          suppressEnterUntil = current + HID_IDLE_RESET_MS
          options.onScan(code)
          return
        }
        abort()
        return
      }

      if (event.key.length !== 1) {
        if (provisional || committed) abort()
        return
      }

      const gapFromLast = lastAt === null ? null : current - lastAt
      if (gapFromLast !== null && gapFromLast > HID_INTER_KEY_MS) abort()

      const next = buffer + event.key
      if (!isViable(next)) {
        abort()
        lastAt = current
        return
      }

      buffer = next
      lastAt = current
      // A scanner burst must not leak into focused inputs or global shortcuts.
      if (gapFromLast !== null && gapFromLast <= HID_INTER_KEY_MS) {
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
      if (buffer.length > HID_MAX_CODE_LENGTH) abort()
    },
    reset: clear,
  }
}
