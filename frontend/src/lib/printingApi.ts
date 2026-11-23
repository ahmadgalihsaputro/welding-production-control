import { api } from './api'

export async function spoolKanbanLabel(printer: string, pngBase64: string): Promise<void> {
  await api.post<{ ok: boolean }>('/printing/spool', { printer, pngBase64 })
}

export async function listWindowsPrinters(): Promise<string[]> {
  return api.get<string[]>('/printing/windows-printers')
}
