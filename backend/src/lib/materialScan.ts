export function resolveSupplierLine(payloadLine: unknown, partLine?: string | null): string | null {
  if (typeof payloadLine === 'string' && payloadLine.trim()) return payloadLine.trim()
  return partLine?.trim() || null
}

export function scanResultQuantity(result: {
  request: { qty?: number; boxes?: number; pcsPerBox?: number }
}): number {
  const { qty, boxes, pcsPerBox } = result.request
  if (typeof qty === 'number' && Number.isFinite(qty) && qty > 0) return qty
  if (typeof boxes === 'number' && typeof pcsPerBox === 'number') {
    const total = boxes * pcsPerBox
    if (Number.isFinite(total) && total > 0) return total
  }
  return 0
}

export function stockMovementForRequest(
  request: {
    kind: string
    destination: string
    boxes: number
    pcsPerBox: number
    stockMovedAtScan: boolean
  },
  phase: 'scan' | 'close',
  nextStatus?: string,
): { type: 'Supply Issue' | 'Store In'; delta: number } | null {
  if (phase !== 'close') return null
  if (nextStatus !== 'received' && nextStatus !== 'completed') return null
  if (request.stockMovedAtScan) return null

  const quantity = request.boxes * request.pcsPerBox
  const issue =
    request.destination === 'Supplier' || request.kind === 'request' || request.kind === 'pickup'
  return issue
    ? { type: 'Supply Issue', delta: -quantity }
    : { type: 'Store In', delta: quantity }
}
