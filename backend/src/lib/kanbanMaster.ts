export interface QtySources {
  kanbanConfigQty?: number | null
  stockPackaging?: number | null
  partPackaging?: number | null
}

export interface ResolvedQtyPerKanban {
  value: number
  source: 'KanbanPartConfig.quantity' | 'ProductionPart.packaging' | 'StockItem.packaging'
  mismatches: string[]
}

export function resolveQtyPerKanban(sources: QtySources): ResolvedQtyPerKanban {
  const candidates: Array<[ResolvedQtyPerKanban['source'], number | null | undefined]> = [
    ['KanbanPartConfig.quantity', sources.kanbanConfigQty],
    ['ProductionPart.packaging', sources.partPackaging],
    ['StockItem.packaging', sources.stockPackaging],
  ]
  const selected = candidates.find(([, candidate]) => candidate !== null && candidate !== undefined)
  if (!selected || typeof selected[1] !== 'number' || selected[1] < 1) {
    throw new Error('Qty per kanban master tidak ditemukan.')
  }
  const [source, value] = selected
  return { value, source, mismatches: getQtyMismatches(sources, value) }
}

export function calcPlanKanban(planPcs: number, qtyPerKanban: number): number {
  if (planPcs < 1 || qtyPerKanban < 1) throw new Error('Qty plan/kanban tidak valid.')
  return Math.ceil(planPcs / qtyPerKanban)
}

export function getQtyMismatches(sources: QtySources, value: number): string[] {
  const mismatches: string[] = []
  for (const [name, candidate] of Object.entries(sources)) {
    if (typeof candidate === 'number' && candidate >= 1 && candidate !== value) mismatches.push(name)
  }
  return mismatches
}

export function reportQtyMismatches(partNumber: string, sources: QtySources, resolved: ResolvedQtyPerKanban): string | null {
  const mismatches = getQtyMismatches(sources, resolved.value)
  if (mismatches.length === 0) return null
  return `Qty per kanban mismatch ${partNumber}: using ${resolved.source}=${resolved.value}; differing ${mismatches.join(', ')}`
}
