export interface AreaKey {
  line: string
  type: string
  partNumbers: string[]
}

export interface QueueAccessItem {
  line: string | null
  type: string
  partNumber: string
  targetShift?: number | null
  archived?: boolean
}

export type AuthorizationResult = { ok: true } | { ok: false; status: number; message: string }

const denied = (message: string): AuthorizationResult => ({ ok: false, status: 403, message })

function operatorTypes(role: string): string[] {
  if (role === 'operator_assy') return ['Assy']
  if (role === 'operator_sub_assy') return ['Sub_Assy']
  if (role === 'operator_both') return ['Assy', 'Sub_Assy']
  return []
}

function matchesOperatorArea(role: string, item: QueueAccessItem, areas: AreaKey[]): boolean {
  if (!['operator_assy', 'operator_sub_assy', 'operator_both'].includes(role)) return false
  return areas.some((area) => {
    if (area.line !== item.line || area.type !== item.type) return false
    if (role === 'operator_assy' && item.type !== 'Assy') return false
    if (role === 'operator_sub_assy' && item.type !== 'Sub_Assy') return false
    if (role === 'operator_both' && item.type !== 'Assy' && item.type !== 'Sub_Assy') return false
    return area.partNumbers.length === 0 || area.partNumbers.includes(item.partNumber)
  })
}

/**
 * Prisma filter for an operator's queue reads. Unknown roles and operators
 * without a valid area configuration match nothing (fail closed).
 */
export function operatorQueueWhere(role: string, areas: AreaKey[]): Record<string, unknown> {
  if (role === 'admin' || role === 'leader' || role === 'management') return {}
  const types = operatorTypes(role)
  if (types.length === 0 || areas.length === 0) return { id: { in: [] } }
  const scoped = areas.filter((area) => types.includes(area.type))
  if (scoped.length === 0) return { id: { in: [] } }
  return {
    AND: [
      { type: { in: types } },
      {
        OR: scoped.map((area) => ({
          line: area.line,
          type: area.type,
          ...(area.partNumbers.length > 0 ? { partNumber: { in: area.partNumbers } } : {}),
        })),
      },
    ],
  }
}

export function visibleQueueItems<T extends QueueAccessItem>(
  role: string,
  items: T[],
  areas: AreaKey[],
): T[] {
  if (role === 'admin' || role === 'leader' || role === 'management') return items
  if (operatorTypes(role).length === 0) return []
  return items.filter((item) => matchesOperatorArea(role, item, areas))
}

export function authorizePrint(
  role: string,
  item: QueueAccessItem,
  areas: AreaKey[],
  effectiveShift: 1 | 2 | null,
): AuthorizationResult {
  if (!['operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'].includes(role)) {
    return denied('Role ini tidak memiliki izin untuk mencetak kanban.')
  }
  if (item.archived) {
    return denied('Antrean sudah dibatalkan dan tidak dapat dicetak.')
  }
  // Admin is superuser: any area, any shift. Stock and status validation still run downstream.
  if (role === 'admin') return { ok: true }
  // Leader keeps the area bypass but loses the cross-shift print bypass.
  if (role !== 'leader' && !matchesOperatorArea(role, item, areas)) {
    return denied('Kanban ini berada di luar area kerja operator.')
  }
  if (effectiveShift !== 1 && effectiveShift !== 2) {
    return denied('Shift akun belum dapat ditentukan. Hubungi Admin untuk memperbaiki konfigurasi shift.')
  }
  if (item.targetShift !== 1 && item.targetShift !== 2) {
    return denied('Antrean belum memiliki target shift dan tidak dapat dicetak.')
  }
  if (item.targetShift !== effectiveShift) {
    return denied(`Khusus operator Shift ${item.targetShift}.`)
  }
  return { ok: true }
}

export function authorizeQueueMutation(
  role: string,
  item: QueueAccessItem,
  areas: AreaKey[],
  fields: string[],
): AuthorizationResult {
  const privileged = role === 'admin' || role === 'leader'
  if (fields.some((field) => field === 'status')) {
    if (!privileged) return denied('Hanya admin atau leader yang dapat mengubah status.')
    return { ok: true }
  }
  if (role === 'leader') return { ok: true }
  if (!['operator_assy', 'operator_sub_assy', 'operator_both'].includes(role)) {
    return denied('Role ini tidak dapat mengubah antreian.')
  }
  if (!matchesOperatorArea(role, item, areas)) {
    return denied('Kanban ini berada di luar area kerja operator.')
  }
  return { ok: true }
}
