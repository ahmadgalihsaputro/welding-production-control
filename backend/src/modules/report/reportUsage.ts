export interface MaterialUsageMutation {
  partNumber: string
  type: string
  qty: number
  /** Set for a Reversal row so the original movement can be offset correctly. */
  originalType?: string
}

export interface MaterialUsagePlan {
  partNumber: string
  pcs: number
}

export function buildMaterialUsage(
  mutations: MaterialUsageMutation[],
  planned: MaterialUsagePlan[],
  requested: MaterialUsagePlan[],
) {
  const rows = new Map<
    string,
    {
      partNumber: string
      plannedPcs: number
      requestedPcs: number
      consumedPcs: number
      returnedPcs: number
      netPcs: number
    }
  >()

  const row = (partNumber: string) => {
    const existing = rows.get(partNumber)
    if (existing) return existing
    const created = {
      partNumber,
      plannedPcs: 0,
      requestedPcs: 0,
      consumedPcs: 0,
      returnedPcs: 0,
      netPcs: 0,
    }
    rows.set(partNumber, created)
    return created
  }

  for (const item of mutations) {
    const target = row(item.partNumber)
    // Ledger stock-out rows are negative; usage is reported as positive pcs.
    if (item.type === 'Collect Pickup') target.consumedPcs += Math.abs(item.qty)
    if (item.type === 'Return Accepted') target.returnedPcs += Math.abs(item.qty)
    // A reversal carries the opposite sign. Only material movements affect usage.
    if (item.type === 'Reversal' && item.originalType === 'Collect Pickup') {
      target.consumedPcs -= Math.abs(item.qty)
    }
    if (item.type === 'Reversal' && item.originalType === 'Return Accepted') {
      target.returnedPcs -= Math.abs(item.qty)
    }
  }
  for (const item of planned) row(item.partNumber).plannedPcs += item.pcs
  for (const item of requested) row(item.partNumber).requestedPcs += item.pcs

  for (const item of rows.values()) {
    item.netPcs = item.consumedPcs - item.returnedPcs
  }
  return Array.from(rows.values()).sort((a, b) => a.partNumber.localeCompare(b.partNumber))
}
