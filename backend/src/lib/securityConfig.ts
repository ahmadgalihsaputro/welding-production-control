const defaultOrigin = 'http://localhost:5173'
const defaultRateLimit = { windowMs: 900000, max: 100 }

export function parseCorsOrigins(value: string | undefined): string[] | true {
  const raw = (value ?? defaultOrigin).trim()
  if (!raw) return [defaultOrigin]
  if (raw === '*') return true
  return raw.split(',').map((origin) => origin.trim()).filter(Boolean)
}

export function rateLimitConfig(value: string | undefined): { windowMs: number; max: number } {
  if (!value?.trim()) return defaultRateLimit
  const [windowPart, maxPart] = value.split(':')
  const windowMs = Number(windowPart)
  const max = Number(maxPart)
  if (!Number.isInteger(windowMs) || windowMs <= 0 || !Number.isInteger(max) || max <= 0) {
    return defaultRateLimit
  }
  return { windowMs, max }
}
