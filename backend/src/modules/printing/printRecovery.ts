import type { Prisma } from '@prisma/client'
import { applyStockMovement } from '../../shared/stock.js'

export type PrintRecoveryAction = 'mark-failed' | 'confirm-printed'

export interface PrintRecoveryItem {
  id: string
  partNumber: string
  type: string
  line: string | null
  process: string | null
  archived: boolean
  status: string
  printStatus: string
  printedQty: number
  printedKanbans: number
  taken: number
}

export class PrintRecoveryError extends Error {
  status: number
  constructor(message: string, status = 409) {
    super(message)
    this.name = 'PrintRecoveryError'
    this.status = status
  }
}

const recoverableStatuses = ['printing', 'unknown']

/** Admin must resolve uncertainty physically; the system never guesses. */
export function printRecoveryBlockReason(
  item: Pick<PrintRecoveryItem, 'archived' | 'status' | 'printStatus' | 'printedQty' | 'taken'>,
  jobs: Array<{ spoolStatus: string }>,
  action: PrintRecoveryAction,
): string | null {
  if (item.archived) return 'Antrean sudah dibatalkan dan tidak dapat dipulihkan.'
  if (item.status === 'complete') return 'Antrean sudah selesai dan tidak perlu pemulihan cetak.'
  if (jobs.some((job) => job.spoolStatus === 'sending')) {
    return 'Masih ada job yang sedang dikirim ke spooler; hasil belum pasti.'
  }
  if (!recoverableStatuses.includes(item.printStatus)) {
    return 'Status cetak item ini tidak perlu dipulihkan.'
  }
  if (action === 'confirm-printed' && item.printedQty >= item.taken) {
    return 'Jumlah cetak sudah tercatat penuh. Periksa antrean sebelum mencetak ulang.'
  }
  return null
}

export interface RecoverQueuePrintInput {
  action: PrintRecoveryAction
  item: PrintRecoveryItem
  jobs: Array<{ id: string; spoolStatus: string }>
  reason: string
  user: { id: string; name: string }
}

/** Resolves one uncertain print. The queue update is conditional so a replay is a no-op. */
export async function recoverQueuePrint(
  tx: Prisma.TransactionClient,
  input: RecoverQueuePrintInput,
) {
  const { action, item, reason, user } = input
  const blocked = printRecoveryBlockReason(item, input.jobs, action)
  if (blocked) throw new PrintRecoveryError(blocked)

  if (action === 'confirm-printed') {
    const updated = await tx.queueItem.updateMany({
      where: {
        id: item.id,
        archived: false,
        printStatus: { in: ['printing', 'unknown'] },
        printedQty: item.printedQty,
      },
      data: {
        printStatus: 'printed',
        printedQty: item.taken,
        printedKanbans: { increment: 1 },
      },
    })
    if (updated.count !== 1) throw new PrintRecoveryError('Status antrean berubah. Muat ulang data.')
    await tx.queuePrintJob.updateMany({
      where: { queueItemId: item.id, spoolStatus: { in: ['unknown', 'sending'] } },
      data: { spoolStatus: 'spooled', failureReason: null },
    })
    await applyStockMovement(tx, {
      partNumber: item.partNumber,
      delta: item.taken - item.printedQty,
      type: 'Store In',
      reference: `PRINT-RECOVER:${item.id}:${item.printedQty}`,
      user: user.name,
    })
  }

  if (action === 'mark-failed') {
    const updated = await tx.queueItem.updateMany({
      where: { id: item.id, archived: false, printStatus: { in: ['printing', 'unknown'] } },
      data: { printStatus: 'pending' },
    })
    if (updated.count !== 1) throw new PrintRecoveryError('Status antrean berubah. Muat ulang data.')
    await tx.queuePrintJob.updateMany({
      where: { queueItemId: item.id, spoolStatus: { in: ['unknown', 'sending'] } },
      data: { spoolStatus: 'failed', failureReason: reason },
    })
  }

  await tx.auditLog.create({
    data: {
      title:
        action === 'confirm-printed'
          ? `Cetak Kanban ${item.partNumber} dikonfirmasi manual`
          : `Cetak Kanban ${item.partNumber} ditandai gagal`,
      detail: `Queue Item ${item.id} · ${action} · alasan: ${reason} · oleh ${user.name}`,
      type: item.type,
      line: item.line,
      process: item.process,
    },
  })

  return tx.queueItem.findUniqueOrThrow({ where: { id: item.id } })
}
