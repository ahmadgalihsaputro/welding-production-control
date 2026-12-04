export interface QueueAllocationItem {
  targetShift?: number | null
  line?: string | null
}

export function unallocatedQueueItems<T extends QueueAllocationItem>(
  items: T[],
  activeLine: string,
): T[] {
  return items.filter(
    (item) =>
      !item.targetShift &&
      (activeLine === 'all' || item.line === activeLine),
  )
}

export function countAllocatedQueueItems(
  items: QueueAllocationItem[],
  activeLine: string,
): number {
  return items.filter(
    (item) =>
      Boolean(item.targetShift) &&
      (activeLine === 'all' || item.line === activeLine),
  ).length
}
