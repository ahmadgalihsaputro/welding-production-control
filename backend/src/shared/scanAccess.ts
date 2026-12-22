import { getKanbanPartType } from './scan.js'

export type ScanPartType = 'Assy' | 'Sub_Assy' | 'Press_Part' | 'Child_Part' | 'Bolt' | 'Nut' | null

export type ProductionPartType = Exclude<ScanPartType, null>

export type ScanAuthorization = { ok: true } | { ok: false; status: number; message: string }

export const scanRoles = [
  'operator_assy',
  'operator_sub_assy',
  'operator_both',
  'leader',
  'admin',
] as const

const denied = (message: string): ScanAuthorization => ({ ok: false, status: 403, message })

export function authorizeScanCode(role: string, code: string): ScanAuthorization {
  return authorizeScanRole(role, getKanbanPartType(code))
}

export function authorizeScanRole(role: string, partType: ScanPartType): ScanAuthorization {
  if (!scanRoles.includes(role as (typeof scanRoles)[number])) {
    return denied('Role ini tidak memiliki izin untuk melakukan scan.')
  }
  if (partType === null) return { ok: true }
  const isNewPartType = partType === 'Press_Part' || partType === 'Child_Part' || partType === 'Bolt' || partType === 'Nut'
  if (role === 'operator_assy' && partType !== 'Assy' && !isNewPartType) {
    return denied('Operator Assy hanya dapat melakukan scan kanban Assy.')
  }
  if (role === 'operator_sub_assy' && partType !== 'Sub_Assy' && !isNewPartType) {
    return denied('Operator Sub Assy hanya dapat melakukan scan kanban Sub Assy.')
  }
  return { ok: true }
}
