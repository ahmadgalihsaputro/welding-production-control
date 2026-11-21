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
