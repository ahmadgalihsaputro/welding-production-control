export interface ScanDedupe {
  shouldIgnore(code: string): boolean
  reset(): void
}

export function createScanDedupe(
  windowMs: number = 1500,
  now: () => number = () => Date.now(),
): ScanDedupe {
  let lastCode: string | null = null
  let lastAt = 0

  return {
    shouldIgnore(code) {
      const normalized = code.trim().toUpperCase()
      const current = now()
      const duplicate = normalized === lastCode && current - lastAt < windowMs
      lastCode = normalized
      lastAt = current
      return duplicate
    },
    reset() {
      lastCode = null
      lastAt = 0
    },
  }
}
