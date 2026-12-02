import { api } from './api'

export interface RegisteredPrinter {
  id: string
  name: string
  windowsPrinterName: string
}

export async function spoolKanbanLabel(printerId: string, pngBase64: string): Promise<void> {
  await api.post<{ ok: boolean }>('/printing/spool', { printerId, pngBase64 })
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
