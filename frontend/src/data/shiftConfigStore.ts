import { shifts as defaultShifts } from './mock'
import type { ShiftConfig } from '../types'

let current: ShiftConfig[] = defaultShifts.map((shift) => ({ ...shift }))
const listeners = new Set<() => void>()

export function getShiftConfigs(): ShiftConfig[] {
  return current
}

export function setShiftConfigs(next: ShiftConfig[]): void {
  current = next.map((shift) => ({ ...shift }))
  listeners.forEach((listener) => listener())
}

export function subscribeShiftConfigs(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
