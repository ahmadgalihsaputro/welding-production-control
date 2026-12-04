export interface QueueAllocationCandidate {
  targetShift: number | null
  status: string
}

/** A scanned queue item is allocated exactly once; auto-allocated items are never reallocated. */
export function queueAllocationError(item: QueueAllocationCandidate): string | null {
  if (item.status === 'complete') return 'Antrean sudah selesai dan tidak dapat dialokasikan ulang.'
  if (item.targetShift !== null) return `Antrean sudah dialokasikan ke Shift ${item.targetShift}.`
  return null
}
