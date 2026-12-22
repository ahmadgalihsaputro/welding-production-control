import type { Response } from 'express'
import { authenticate, requireRole, type AuthenticatedRequest } from '../middleware/auth.js'
import { prisma } from '../shared/prisma.js'
import { scanRoles } from '../shared/scanAccess.js'
import { splitScanCode } from '../shared/scan.js'
import {
  deriveScanSource,
  normalizePairingCode,
  selectPairingCode,
  type ScanPrincipal,
  type ScanUserPrincipal,
} from '../shared/scanPrincipal.js'

export interface ScanRequest extends AuthenticatedRequest {
  scanPrincipal?: ScanPrincipal
  scanPairingCode?: string
  scanDeviceName?: string
}

export interface ScanDeviceLike {
  id: string
  name: string
  type: string
  status: string
  pairingCode: string | null
}

export interface ScanAuthDeps {
  authenticateUser(req: ScanRequest, res: unknown, next: () => void): void
  requireScanRole(req: ScanRequest, res: unknown, next: () => void): void
  findDeviceByPairingCode(code: string): Promise<ScanDeviceLike | null>
}

const missingPairingMessage = 'Scan ditolak: kode pairing scanner wajib ada pada prefix barcode atau pilih scanner.'
const inactiveDeviceMessage = 'Scanner tidak terdaftar atau tidak aktif di Device Management.'

export function createScanAuth(deps: ScanAuthDeps) {
  const waitForScanAuth = (req: ScanRequest, res: unknown): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      let settled = false
      const settle = (ok: boolean): void => {
        if (settled) return
        settled = true
        resolve(ok)
      }
      const fail = (): void => settle(false)
      const resLike = res as unknown as { on?: (event: string, listener: () => void) => void }
      resLike.on?.('finish', fail)
      deps.authenticateUser(req, res, () => settle(true))
      if (req.user) settle(true)
    })

  const handler = async (req: ScanRequest, res: unknown, next: (err?: unknown) => void): Promise<void> => {
    try {
      const respondWith = (status: number, message: string): void => {
        ;(res as Response).status(status).json({ message })
      }

      const split = splitScanCode(typeof req.body?.code === 'string' ? req.body.code : '')
      const prefixCode = split.deviceCode ?? null
      const bodyCode = normalizePairingCode(req.body?.pairingCode)
      const hasPrefix = Boolean(prefixCode)

      const resolveOnlineDevice = async (code: string): Promise<ScanDeviceLike | null> => {
        const device = await deps.findDeviceByPairingCode(code)
        if (!device || device.type !== 'Scanner' || device.status !== 'online') {
          respondWith(403, inactiveDeviceMessage)
          return null
        }
        return device
      }

      if (req.headers.authorization) {
        const authenticated = await waitForScanAuth(req, res)
        if (!authenticated) return
        deps.requireScanRole(req, res, () => {})
        const user = req.user
        if (!user || !(scanRoles as readonly string[]).includes(user.role)) return
        if (req.body?.source === 'hid' && !hasPrefix && !bodyCode) {
          req.scanDeviceName = 'HID'
          req.scanPrincipal = {
            kind: 'user',
            id: user.id,
            name: user.name,
            role: user.role,
            areas: user.areas ?? [],
            source: 'hid',
          }
          req.scanPairingCode = undefined
          next()
          return
        }
        const selection = selectPairingCode(prefixCode, bodyCode)
        if (!selection.ok) {
          respondWith(selection.status, selection.message)
          return
        }
        if (!selection.code) {
          respondWith(403, missingPairingMessage)
          return
        }
        const device = await resolveOnlineDevice(selection.code)
        if (!device) return
        req.scanDeviceName = device.name
        const source = deriveScanSource(true, hasPrefix)
        const principal: ScanUserPrincipal = {
          kind: 'user',
          id: user.id,
          name: user.name,
          role: user.role,
          areas: user.areas ?? [],
          scannerDeviceId: device.id,
          source,
        }
        req.scanPrincipal = principal
        req.scanPairingCode = selection.code
        next()
        return
      }

      const selection = selectPairingCode(prefixCode, bodyCode)
      if (!selection.ok) {
        respondWith(selection.status, selection.message)
        return
      }
      if (!selection.code) {
        respondWith(403, missingPairingMessage)
        return
      }
      const device = await resolveOnlineDevice(selection.code)
      if (!device) return
      req.scanDeviceName = device.name
      const principal: ScanPrincipal = {
        kind: 'device',
        id: device.id,
        name: device.name,
        pairingCode: device.pairingCode ?? selection.code,
        scannerDeviceId: device.id,
        source: 'wireless',
      }
      req.scanPrincipal = principal
      req.scanPairingCode = selection.code
      next()
    } catch (error) {
      next(error)
    }
  }

  return handler
}

export const authenticateScan = createScanAuth({
  authenticateUser: (req, res, next) => {
    authenticate(req as AuthenticatedRequest, res as Response, next)
  },
  requireScanRole: (req, res, next) => {
    requireRole(...(scanRoles as unknown as string[]))(req as AuthenticatedRequest, res as Response, next)
  },
  findDeviceByPairingCode: async (code: string) => {
    const device = await prisma.device.findFirst({
      where: { type: 'Scanner', pairingCode: code, status: 'online' },
    })
    if (!device) return null
    return {
      id: device.id,
      name: device.name,
      type: device.type,
      status: device.status,
      pairingCode: device.pairingCode,
    }
  },
})
