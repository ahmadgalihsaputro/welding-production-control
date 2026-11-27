export interface HidScanKeyEvent {
  key: string
  isComposing?: boolean
  keyCode?: number
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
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

const prefixLead = /^SCN-[A-Z0-9-]*\s*$/
const prefixWithPayload = /^SCN-[A-Z0-9-]+\s*\|/

function isViable(buffer: string): boolean {
  return 'SCN-'.startsWith(buffer) || prefixLead.test(buffer) || prefixWithPayload.test(buffer)
}

export function createHidScanner(options: HidScannerOptions): HidScanner {
  const now = options.now ?? (() => Date.now())
  let buffer = ''
  let started = false
  let lastAt: number | null = null

  function clear(): void {
    buffer = ''
    started = false
    lastAt = null
  }

  function abort(): void {
    const wasStarted = started
    clear()
    if (wasStarted) options.onCandidateEnd(false)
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
        if (started) abort()
        return
      }

      const current = now()
      if (lastAt !== null && current - lastAt > HID_IDLE_RESET_MS) abort()

      if (event.key === SCAN_TERMINATOR) {
        const inTime = lastAt === null || current - lastAt <= HID_INTER_KEY_MS
        if (
          started &&
          inTime &&
          SCAN_PREFIX_PATTERN.test(buffer) &&
          buffer.length >= HID_MIN_CODE_LENGTH
        ) {
          event.preventDefault()
          event.stopPropagation()
          const code = buffer
          clear()
          options.onCandidateEnd(true)
          options.onScan(code)
        } else if (started) {
          abort()
        }
        return
      }

      if (event.key.length !== 1) {
        if (started) {
          event.preventDefault()
          abort()
        }
        return
      }

      if (lastAt !== null && current - lastAt > HID_INTER_KEY_MS) abort()

      const next = buffer + event.key
      if (!isViable(next)) {
        clear()
        lastAt = current
        return
      }

      buffer = next
      lastAt = current
      if (!started && buffer.startsWith('SCN-')) {
        started = true
        options.onCandidateStart()
      }
      if (started) event.preventDefault()
      if (buffer.length > HID_MAX_CODE_LENGTH) abort()
    },
    reset: clear,
  }
}
