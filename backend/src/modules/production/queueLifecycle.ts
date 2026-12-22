export interface QueueCancelState {
  archived: boolean
  status: string
  printStatus: string
  printedQty: number
  weeklyPlanReleaseSlotId?: string | null
}

/** Cancel is only safe while the item is active and no print has been accepted. */
export function queueCancelBlockReason(item: QueueCancelState): string | null {
  if (item.archived) return 'Antrean sudah dibatalkan.'
  if (item.weeklyPlanReleaseSlotId) return 'Antrean ini dikelola Weekly Plan. Ubah melalui Edit Jadwal.'
  if (item.status === 'complete') return 'Antrean sudah selesai dan tidak dapat dibatalkan.'
  if (item.printStatus === 'printing') {
    return 'Antrean sedang dicetak. Tunggu hasil spooler sebelum membatalkan.'
  }
  if (item.printStatus === 'unknown') {
    return 'Hasil cetak antrean belum pasti. Periksa printer dan rekonsiliasi sebelum membatalkan.'
  }
  if (item.printStatus !== 'pending') return 'Antrean yang sudah dicetak tidak dapat dibatalkan.'
  if (item.printedQty > 0) return 'Antrean yang sudah dicetak tidak dapat dibatalkan.'
  return null
}

/** Restoring after the collect stock was reversed would let the same box print twice. */
export function queueRestoreBlockReason(
  item: { archived: boolean; weeklyPlanReleaseSlotId?: string | null },
  collectStockReversed: boolean,
): string | null {
  if (item.weeklyPlanReleaseSlotId) return 'Antrean ini dikelola Weekly Plan. Ubah melalui Edit Jadwal.'
  if (!item.archived) return 'Antrean tidak dalam status dibatalkan.'
  if (collectStockReversed) {
    return 'Stok pengambilan antrean ini sudah dikembalikan. Buat antrean baru, jangan dipulihkan.'
  }
  return null
}
