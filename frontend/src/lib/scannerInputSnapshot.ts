export interface InputSnapshot {
  restore(): void
}

interface InputLike {
  value: string
  selectionStart: number | null
  selectionEnd: number | null
  setSelectionRange(start: number, end: number): void
  dispatchEvent(event: Event): boolean
}

function isInputLike(value: unknown): value is InputLike {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<InputLike>
  return (
    typeof candidate.value === 'string' &&
    typeof candidate.setSelectionRange === 'function' &&
    typeof candidate.dispatchEvent === 'function'
  )
}

export function captureInputSnapshot(active: unknown): InputSnapshot | null {
  if (!isInputLike(active)) return null
  const previousValue = active.value
  const previousStart = active.selectionStart
  const previousEnd = active.selectionEnd
  return {
    restore() {
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(active) ?? {}, 'value')
      if (descriptor?.set) descriptor.set.call(active, previousValue)
      else active.value = previousValue
      active.dispatchEvent(new Event('input', { bubbles: true }))
      if (previousStart !== null && previousEnd !== null) {
        active.setSelectionRange(previousStart, previousEnd)
      }
    },
  }
}
