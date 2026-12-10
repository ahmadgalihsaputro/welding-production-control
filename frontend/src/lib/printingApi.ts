import { api } from './api'

export interface RegisteredPrinter {
  id: string
  name: string
  windowsPrinterName: string
}

export async function spoolKanbanLabel(
  printerId: string,
  pngBase64: string,
  queueItem?: { queueItemId: string; requestId: string; quantity: number },
): Promise<{ ok: boolean; duplicate?: boolean }> {
  return api.post<{ ok: boolean; duplicate?: boolean }>('/printing/spool', {
    printerId,
    pngBase64,
    ...(queueItem ? {
      queueItemId: queueItem.queueItemId,
      requestId: queueItem.requestId,
      queueItemQuantity: queueItem.quantity,
    } : {}),
  })
}

export async function testPrintDevice(deviceId: string): Promise<{ ok: boolean; printer: string }> {
  return api.post<{ ok: boolean; printer: string }>('/printing/test-print', { deviceId })
}

export async function listWindowsPrinters(): Promise<string[]> {
  return api.get<string[]>('/printing/windows-printers')
}

export async function listRegisteredPrinters(): Promise<RegisteredPrinter[]> {
  return api.get<RegisteredPrinter[]>('/printing/printers')
}

export interface QueuePrintJobRecord {
  id: string
  queueItemId: string
  partNumber: string
  model: string
  type: string
  line: string | null
  printerName: string
  printedBy: string
  spoolStatus: string
  failureReason: string | null
  createdAt: string
}

export async function listQueuePrintJobs(): Promise<QueuePrintJobRecord[]> {
  return api.get<QueuePrintJobRecord[]>('/production/queue/print-jobs')
}

export async function recoverQueuePrint(input: {
  queueItemId: string
  action: 'mark-failed' | 'confirm-printed'
  reason: string
}): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>('/printing/print/recover', input)
}
