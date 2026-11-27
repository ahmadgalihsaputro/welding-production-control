import type { AreaKey } from './queueAccess.js'
import { authorizeScanRole, type ScanPartType } from './scanAccess.js'

export type ScanSource = 'wireless' | 'hid' | 'manual'

export interface ScanUserPrincipal {
  kind: 'user'
  id: string
  name: string
  role: string
  areas: AreaKey[]
  scannerDeviceId?: string
  source: ScanSource
}

export interface ScanDevicePrincipal {
  kind: 'device'
  id: string
  name: string
  pairingCode: string
  scannerDeviceId: string
  source: ScanSource
}

export type ScanPrincipal = ScanUserPrincipal | ScanDevicePrincipal

export function normalizePairingCode(value: string | null | undefined): string | null {
  const normalized = value?.trim().toUpperCase()
  return normalized ? normalized : null
}

export function selectPairingCode(
  prefixCode: string | null,
  bodyCode: string | null,
): { ok: true; code: string | null } | { ok: false; status: number; message: string } {
  const prefix = normalizePairingCode(prefixCode)
  const body = normalizePairingCode(bodyCode)
  if (prefix && body && prefix !== body) {
    return {
      ok: false,
      status: 400,
      message: 'Pairing code pada prefix berbeda dengan pairing code di body.',
    }
  }
  return { ok: true, code: prefix ?? body }
}

export function deriveScanSource(hasAuthorization: boolean, hasPrefix: boolean): ScanSource {
  if (!hasAuthorization) return 'wireless'
  return hasPrefix ? 'hid' : 'manual'
}

export function authorizeScanPrincipal(
  principal: ScanPrincipal,
  partType: string | null,
): { ok: boolean; status?: number; message?: string } {
  if (principal.kind === 'device') return { ok: true }
  return authorizeScanRole(principal.role, partType as ScanPartType)
}
