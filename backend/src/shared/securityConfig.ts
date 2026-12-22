const defaultOrigin = 'http://localhost:5173'
const defaultRateLimit = { windowMs: 900000, max: 100 }

export function parseCorsOrigins(value: string | undefined): string[] {
  const raw = (value ?? defaultOrigin).trim()
  if (!raw) return [defaultOrigin]
  if (raw.split(',').some((origin) => origin.trim() === '*')) {
    throw new Error('CORS wildcard (*) is not allowed when credentials are enabled.')
  }
  return raw.split(',').map((origin) => origin.trim()).filter(Boolean)
}

export function rateLimitConfig(value: string | undefined): { windowMs: number; max: number } {
  if (!value?.trim()) return defaultRateLimit
  const segments = value.split(':')
  if (segments.length !== 2) return defaultRateLimit
  const [windowPart, maxPart] = segments
  const windowMs = Number(windowPart)
  const max = Number(maxPart)
  if (!Number.isInteger(windowMs) || windowMs <= 0 || !Number.isInteger(max) || max <= 0) {
    return defaultRateLimit
  }
  return { windowMs, max }
}

export function loginRateLimitKey(req: { ip?: string; body?: unknown }): string {
  return `login:${req.ip ?? 'unknown'}`
}

export function printRateLimitKey(req: { user?: { id?: string }; ip?: string }): string {
  return `print:${req.user?.id ?? req.ip ?? 'unknown'}`
}
