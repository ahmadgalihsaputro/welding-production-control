export interface KanbanQrData {
  partNumber?: string | null
}

// The physical Kanban QR carries the part number only. Everything else comes
// from Master Data at scan time.
export function kanbanQrValue(data: KanbanQrData): string {
  return (data.partNumber ?? '').trim().toUpperCase()
}
