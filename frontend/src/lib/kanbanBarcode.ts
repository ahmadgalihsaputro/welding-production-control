import type { KanbanBarcodePayload, ScannedKanban, QueueType } from '../types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function partTypeToUiType(partType: string): QueueType {
  switch (partType) {
    case 'Assy': return 'Assy'
    case 'Sub_Assy': return 'Sub Assy'
    case 'Press_Part': return 'Press Part'
    case 'Child_Part': return 'Child Part'
    case 'Bolt': return 'Bolt'
    case 'Nut': return 'Nut'
    default: return partType as QueueType
  }
}

function isKanbanBarcodePayload(value: unknown): value is KanbanBarcodePayload {
  if (!isRecord(value)) return false
  if (
    value.version !== 1 ||
    typeof value.kanbanId !== 'string' ||
    value.kanbanId.length < 8 ||
    value.kanbanId.length > 128 ||
    'preview' in value ||
    typeof value.partNumber !== 'string' ||
    typeof value.line !== 'string' ||
    typeof value.qty !== 'number' ||
    !Number.isInteger(value.qty) ||
    value.qty <= 0 ||
    typeof value.operator !== 'string' ||
    (value.shift !== 1 && value.shift !== 2) ||
    typeof value.model !== 'string' ||
    typeof value.storeLocation !== 'string' ||
    (value.kanbanType !== 'KD' && value.kanbanType !== 'Reguler') ||
    (value.partType !== 'Assy' &&
      value.partType !== 'Sub_Assy' &&
      value.partType !== 'Press_Part' &&
      value.partType !== 'Child_Part' &&
      value.partType !== 'Bolt' &&
      value.partType !== 'Nut') ||
    typeof value.process !== 'string' ||
    typeof value.nextProcess !== 'string'
  ) {
    return false
  }
  return true
}

// Prefix pairing scanner: SCN-XXXXXXXX|<barcode>. Dibuang sebelum validasi payload.
export function splitScanPrefix(value: string): { deviceCode: string | null; code: string } {
  const trimmed = value.trim()
  const match = trimmed.match(/^(SCN-[A-Z0-9-]+)\|/)
  return match
    ? { deviceCode: match[1], code: trimmed.slice(match[0].length).trim() }
    : { deviceCode: null, code: trimmed }
}

export function parseKanbanBarcode(value: string): KanbanBarcodePayload | null {
  try {
    const decoded: unknown = JSON.parse(value)
    return isKanbanBarcodePayload(decoded) ? decoded : null
  } catch {
    return null
  }
}

export function scannedKanbanFromPayload(
  code: string,
  payload: KanbanBarcodePayload,
): ScannedKanban {
  return {
    code,
    partNumber: payload.partNumber,
    model: payload.model,
    type: partTypeToUiType(payload.partType),
    line: payload.line,
    process: payload.process,
    qty: payload.qty,
  }
}
