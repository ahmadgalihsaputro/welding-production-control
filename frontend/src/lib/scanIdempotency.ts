export function createIdempotencyKey(uuid?: () => string): string {
  try {
    const value = uuid?.() ?? (typeof crypto !== 'undefined' ? crypto.randomUUID() : undefined)
    if (value) return value
  } catch {
    // HTTP hosts can expose crypto without randomUUID. Use a local fallback.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`
}

export function idempotencyKeyForScan<T extends { code: string; key: string }>(
  current: T | null,
  code: string,
  createKey: () => string = createIdempotencyKey,
): T | { code: string; key: string } {
  const normalized = code.trim()
  if (current?.code.trim() === normalized) return current
  return { code: normalized, key: createKey() }
}
