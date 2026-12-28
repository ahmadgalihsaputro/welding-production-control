import type { Prisma } from '@prisma/client'
import { applyStockMovement } from '../../shared/stock.js'

export class PrintFinalizeConflictError extends Error {
  constructor(message = 'Print job was already finalized by another request.') {
    super(message)
    this.name = 'PrintFinalizeConflictError'
  }
}

export interface FinalizeQueuePrintInput {
  queueItem: {
    id: string
    partNumber: string
    type: string
    line: string | null
    process: string | null
    taken: number
    printedQty: number
  }
  printJob: { id: string }
  labelQuantity: number
  printer: string
  user: { id: string; name: string }
}

/**
 * Finalizes one accepted spool job and records its Store In exactly once.
 * The conditional job update runs first so a replay never adds stock twice.
 */
export async function finalizeQueuePrint(
  tx: Prisma.TransactionClient,
  input: FinalizeQueuePrintInput,
) {
  const finalized = await tx.queuePrintJob.updateMany({
    where: { id: input.printJob.id, spoolStatus: { not: 'spooled' } },
    data: { spoolStatus: 'spooled', failureReason: null },
  })
  if (finalized.count !== 1) throw new PrintFinalizeConflictError()

  const nextPrintedQty = Math.min(input.queueItem.taken, input.queueItem.printedQty + input.labelQuantity)
  const nextPrintStatus = nextPrintedQty >= input.queueItem.taken ? 'printed' : 'pending'
  const updated = await tx.queueItem.updateMany({
    where: {
      id: input.queueItem.id,
      archived: false,
      printStatus: 'printing',
      printedQty: input.queueItem.printedQty,
    },
    data: {
      printedQty: nextPrintedQty,
      printedKanbans: { increment: 1 },
      printStatus: nextPrintStatus,
    },
  })
  if (updated.count !== 1) throw new PrintFinalizeConflictError('Queue item changed while finalizing its print job.')

  await applyStockMovement(tx, {
    partNumber: input.queueItem.partNumber,
    delta: input.labelQuantity,
    type: 'Store In',
    reference: `PRINT:${input.printJob.id}`,
    user: input.user.name,
  })

  await tx.auditLog.create({
    data: {
      title: `Kanban ${input.queueItem.partNumber} berhasil dikirim ke spooler`,
      detail: `Queue Item ${input.queueItem.id} · 1 Kanban · ${input.labelQuantity} pcs · ${input.printer} · ${input.user.name}`,
      type: input.queueItem.type,
      line: input.queueItem.line,
      process: input.queueItem.process,
    },
  })

  return tx.queuePrintJob.findUniqueOrThrow({ where: { id: input.printJob.id } })
}

export interface FailQueuePrintBeforeSpoolInput {
  jobId: string
  reason: string
}

/**
 * Records a pre-print rejection (for example an offline printer).
 * Windows never received the job, so the item returns to pending without touching stock or printed quantities.
 */
export async function failQueuePrintBeforeSpool(
  tx: Prisma.TransactionClient,
  input: FailQueuePrintBeforeSpoolInput,
) {
  const job = await tx.queuePrintJob.findUnique({ where: { id: input.jobId } })
  if (!job || job.spoolStatus !== 'sending') return null
  const reason = input.reason.slice(0, 500)
  await tx.queuePrintJob.update({
    where: { id: job.id },
    data: { spoolStatus: 'failed', failureReason: reason },
  })
  await tx.queueItem.updateMany({
    where: { id: job.queueItemId, printStatus: 'printing' },
    data: { printStatus: 'pending' },
  })
  await tx.auditLog.create({
    data: {
      title: `Cetak Kanban ${job.partNumber} gagal: printer tidak aktif`,
      detail: `Queue Item ${job.queueItemId} · ${job.printerName} · ${reason} · tidak ada Kanban yang dianggap tercetak.`,
      type: job.type,
      line: job.line,
    },
  })
  return job
}
