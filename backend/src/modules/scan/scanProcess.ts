import { prisma } from '../../shared/prisma.js'
import {
  createProductionScanFromPartNumber,
  createProductionScanRequest,
  createSupplierQueueRequest,
  deriveHidIdempotencyKey,
  getKanbanPartType,
  resolveKanbanScanCode,
  scopedIdempotencyKey,
  splitScanCode,
  supplierPartTypes,
} from '../../shared/scan.js'
import { publishScanEvent, publishQueueEvent, queueEventCategory, type ScanEvent, type ScanEventSource } from '../../shared/scanEvents.js'
import {
  authorizeScanPrincipal,
  selectPairingCode,
  type ScanPrincipal,
  type ScanSource,
} from '../../shared/scanPrincipal.js'

export type { ScanEvent, ScanEventSource }

export interface ScanActor {
  id: string
  name: string
  kind: 'user' | 'device'
  scannerDeviceId?: string
  source: ScanSource
}

export interface ProcessScanInput {
  principal: ScanPrincipal
  pairingCode?: string
  rawCode: string
  source: ScanSource
  idempotencyKey?: string
  now: number
  deviceName: string
}

export type ScanOutcome =
  | { ok: true; status: 201; destination: ScanEvent['destination']; device: string; request: unknown }
  | { ok: false; status: number; message: string }

export interface ScanProcessDeps {
  updateLastSeen(deviceId: string, at: Date): Promise<void>
  resolveCode(code: string): Promise<{ code: string; partType: string | null; status?: number; error?: string }>
  authorize(principal: ScanPrincipal, partType: string | null): { ok: boolean; status?: number; message?: string }
  createProduction(
    code: string,
    actor: ScanActor,
    now: Date,
  ): Promise<{
    ok: true
    value: {
      id?: string
      code: string
      partNumber: string
      type?: string
      line?: string
      queueItemId?: string
      planStatus?: string
      sourceShift?: number | null
      targetShift?: number | null
      collectDate?: string
    }
  } | { ok: false; status: number; message: string }>
  createProductionFromPartNumber(
    partNumber: string,
    actor: ScanActor,
    now: Date,
    idempotencyKey?: string | null,
  ): Promise<{
    ok: true
    value: {
      id?: string
      code: string
      partNumber: string
      type?: string
      line?: string
      queueItemId?: string
      planStatus?: string
      sourceShift?: number | null
      targetShift?: number | null
      collectDate?: string
    }
  } | { ok: false; status: number; message: string }>
  findSupplierByKey(key: string): Promise<{ code: string; partNumber: string } | null>
  createSupplier(code: string, actor: ScanActor, idempotencyKey: string): Promise<{ ok: true; value: { code: string; partNumber: string; replayed?: boolean } } | { ok: false; status: number; message: string }>
  audit(actor: ScanActor, detail: string): Promise<void>
  publish(event: ScanEvent): void
}

const missingPairingMessage = 'Scan ditolak: kode pairing scanner wajib ada pada prefix barcode atau pilih scanner.'

function auditDetail(actor: ScanActor, base: string): string {
  const suffix = ` | actorKind=${actor.kind}; source=${actor.source}`
  return actor.scannerDeviceId ? `${base}${suffix}; scannerDeviceId=${actor.scannerDeviceId}` : `${base}${suffix}`
}

export const defaultScanProcessDeps: ScanProcessDeps = {
  updateLastSeen: async (deviceId, at) => {
    await prisma.device.update({ where: { id: deviceId }, data: { lastSeen: at } })
  },
  resolveCode: (code) => resolveKanbanScanCode(code),
  authorize: (principal, partType) => authorizeScanPrincipal(principal, partType),
  createProduction: (code, actor, now) => createProductionScanRequest(code, actor, now),
  createProductionFromPartNumber: (partNumber, actor, now, idempotencyKey) => createProductionScanFromPartNumber(partNumber, actor, now, idempotencyKey),
  findSupplierByKey: async (key) => {
    const existing = await prisma.materialRequest.findUnique({ where: { idempotencyKey: key } })
    return existing ? { code: existing.code, partNumber: existing.partNumber } : null
  },
  createSupplier: (code, actor, idempotencyKey) => createSupplierQueueRequest(code, actor, undefined, idempotencyKey),
  // helpers already write the suffixed audit row inside their transactions
  audit: async () => {},
  publish: (event) => publishScanEvent(event),
}

export async function processScanRequest(input: ProcessScanInput, deps: ScanProcessDeps = defaultScanProcessDeps): Promise<ScanOutcome> {
  const split = splitScanCode(input.rawCode)
  const principal = input.principal
  const selection = selectPairingCode(split.deviceCode ?? null, input.pairingCode ?? null)
  if (!selection.ok) {
    return { ok: false, status: selection.status, message: selection.message }
  }
  if (
    !selection.code &&
    !(input.source === 'hid' && principal.kind === 'user' && principal.source === 'hid')
  ) {
    return { ok: false, status: 403, message: missingPairingMessage }
  }

  const scannerDeviceId = principal.scannerDeviceId
  if (scannerDeviceId) {
    await deps.updateLastSeen(scannerDeviceId, new Date(input.now))
  }

  const resolved = await deps.resolveCode(split.code)
  if (resolved.error) {
    return { ok: false, status: resolved.status ?? 409, message: resolved.error }
  }

  const authorization = deps.authorize(principal, resolved.partType)
  if (!authorization.ok) {
    return { ok: false, status: authorization.status ?? 403, message: authorization.message ?? 'Scan ditolak.' }
  }

  const actor: ScanActor = {
    id: principal.kind === 'user' ? principal.id : principal.scannerDeviceId!,
    name: principal.name,
    kind: principal.kind,
    scannerDeviceId,
    source: principal.source,
  }

  const supplierScan = resolved.partType !== null && (supplierPartTypes as readonly string[]).includes(resolved.partType)

  if (resolved.partType && !supplierScan) {
    const isPlainPartNumber = !getKanbanPartType(split.code)
    const result = isPlainPartNumber
      ? await deps.createProductionFromPartNumber(resolved.code, actor, new Date(input.now), input.idempotencyKey)
      : await deps.createProduction(resolved.code, actor, new Date(input.now))
    if (!result.ok) {
      return { ok: false, status: result.status, message: result.message }
    }
    const event: ScanEvent = {
      destination: resolved.partType === 'Assy' ? 'assy' : resolved.partType === 'Sub_Assy' ? 'sub-assy' : 'part',
      partNumber: result.value.partNumber,
      requestCode: result.value.code,
      source: principal.source,
      at: new Date(input.now).toISOString(),
      ...(result.value.queueItemId ? { queueItemId: result.value.queueItemId } : {}),
      ...(result.value.planStatus ? { planStatus: result.value.planStatus } : {}),
      ...(result.value.sourceShift ? { sourceShift: result.value.sourceShift } : {}),
      ...(result.value.targetShift ? { targetShift: result.value.targetShift } : {}),
      ...(result.value.collectDate ? { collectDate: result.value.collectDate } : {}),
      ...(result.value.line ? { line: result.value.line } : {}),
    }
    await deps.audit(
      actor,
      auditDetail(actor, `${result.value.partNumber} · scan ${resolved.partType} · request ${result.value.code} · ${actor.name}`),
    )
    deps.publish(event)
    if (result.value.queueItemId) {
      publishQueueEvent({
        kind: 'created',
        id: result.value.queueItemId,
        queueType: queueEventCategory(result.value.type ?? resolved.partType ?? ''),
        partNumber: result.value.partNumber,
        line: result.value.line ?? null,
        targetShift: result.value.targetShift ?? null,
        targetDate: result.value.collectDate ?? null,
        at: event.at,
      })
    }
    return { ok: true, status: 201, destination: event.destination, device: input.deviceName, request: result.value }
  }

  const headerKey = input.idempotencyKey
  if (headerKey !== undefined && (headerKey.length < 8 || headerKey.length > 128)) {
    return { ok: false, status: 400, message: 'Idempotency-Key harus 8-128 karakter.' }
  }
  const supplierKey = input.idempotencyKey ?? deriveHidIdempotencyKey({
    actorId: actor.id,
    pairingCode: split.deviceCode ?? input.pairingCode ?? null,
    code: split.code,
    now: input.now,
    bucketMs: 2000,
  })
  const idempotencyKey = scopedIdempotencyKey(actor, split.code, supplierKey)
  const existing = await deps.findSupplierByKey(idempotencyKey)
  if (existing) {
    return { ok: true, status: 201, destination: 'supplier', device: input.deviceName, request: existing }
  }
  const result = await deps.createSupplier(split.code, actor, idempotencyKey)
  if (!result.ok) {
    return { ok: false, status: result.status, message: result.message }
  }
  // A concurrent retry can win the unique insert; its row already exists, so do not publish again.
  if (result.value.replayed) {
    return { ok: true, status: 201, destination: 'supplier', device: input.deviceName, request: result.value }
  }
  const event: ScanEvent = {
    destination: 'supplier',
    partNumber: result.value.partNumber,
    requestCode: result.value.code,
    source: principal.source,
    at: new Date(input.now).toISOString(),
    line: null,
  }
  await deps.audit(actor, auditDetail(actor, `${result.value.partNumber} · request ${result.value.code} · ${actor.name}`))
  deps.publish(event)
  publishQueueEvent({
    kind: 'created',
    id: result.value.code,
    queueType: 'Supplier',
    partNumber: result.value.partNumber,
    line: null,
    targetShift: null,
    targetDate: null,
    at: event.at,
  })
  return { ok: true, status: 201, destination: 'supplier', device: input.deviceName, request: result.value }
}
