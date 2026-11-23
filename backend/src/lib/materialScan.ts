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

type MovementType = 'Supply Issue' | 'Store In' | 'Collect Pickup' | 'Return Accepted'

const closedStatuses = new Set(['received', 'completed'])

export function stockMovementForRequest(
  request: {
    kind: string
    destination: string
    boxes: number
    pcsPerBox: number
    stockMovedAtScan: boolean
    currentStatus?: string
  },
  phase: 'scan' | 'close',
  nextStatus?: string,
): { type: MovementType; delta: number } | null {
  if (phase !== 'close') return null
  if (!nextStatus || !closedStatuses.has(nextStatus)) return null
  if (request.stockMovedAtScan) return null
  if (request.currentStatus && closedStatuses.has(request.currentStatus)) return null

  const quantity = request.boxes * request.pcsPerBox
  const movementType: MovementType =
    request.destination === 'Supplier'
      ? 'Supply Issue'
      : request.kind === 'request'
        ? 'Supply Issue'
        : request.kind === 'pickup'
          ? 'Collect Pickup'
          : request.kind === 'return'
            ? 'Return Accepted'
            : 'Store In'
  const delta = movementType === 'Store In' || movementType === 'Return Accepted' ? quantity : -quantity
  return { type: movementType, delta }
}
