import { stockStatus } from '../../shared/stock.js'

interface LedgerEntryLike {
  id: string
  partNumber: string
  qty: number
  time: Date
  createdAt: Date
  type: string
  reference: string
  location: string
}

interface StockLike {
  store: number
  safetyStock: number
  maxStore: number
}

interface QueueLike {
  archived: boolean
  printedQty: number
  printStatus: string
}

interface PrintJobLike {
  spoolStatus: string
}

export interface ReversalContext {
  queue?: QueueLike | null
  job?: PrintJobLike | null
  scanEventTrace?: 'matched' | 'missing' | 'mismatch' | 'ambiguous'
}

export interface LedgerReversalClient {
  $executeRawUnsafe(...args: unknown[]): Promise<unknown>
  ledgerEntry: {
    findUnique(args: any): Promise<LedgerEntryLike | null>
    findFirst(args: any): Promise<{ id: string } | null>
    create(args: any): Promise<{ id: string }>
  }
  stockItem: {
    findUnique(args: any): Promise<StockLike | null>
    findUniqueOrThrow(args: any): Promise<StockLike>
    updateMany(args: any): Promise<{ count: number }>
    update(args: any): Promise<unknown>
  }
  queueItem: {
    findFirst(args: any): Promise<QueueLike | null>
  }
  kanbanScanEvent: {
    findMany(args: any): Promise<Array<{ partNumber: string; qtyPcs: number; queueItemId: string | null }>>
  }
  queuePrintJob: {
    findUnique(args: any): Promise<PrintJobLike | null>
  }
  auditLog: {
    create(args: any): Promise<unknown>
  }
}

interface LedgerReversalRunner {
  $transaction<T>(fn: (tx: LedgerReversalClient) => Promise<T>): Promise<T>
}

export class LedgerReversalError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
  }
}

function referenceId(reference: string, prefix: string): string | null {
  const marker = `${prefix}:`
  if (!reference.startsWith(marker)) return null
  const id = reference.slice(marker.length).trim()
  return id || null
}

function planStockChange(
  entry: Pick<LedgerEntryLike, 'id' | 'partNumber' | 'qty'>,
  stock: StockLike,
) {
  const delta = -entry.qty
  const store = stock.store + delta
  if (store < 0) {
    throw new LedgerReversalError(
      `Stok ${entry.partNumber} tidak cukup untuk membalik transaksi ${entry.id}.`,
      400,
    )
  }
  return {
    store,
    status: stockStatus(store, stock.safetyStock, stock.maxStore),
    delta,
  }
}

/**
 * Reversal must leave the original row intact and never guess about a physical outcome.
 * Business state that the ledger row cannot prove is rejected for manual reconciliation.
 */
export function planLedgerReversal(
  entry: Pick<LedgerEntryLike, 'id' | 'partNumber' | 'qty' | 'type'>,
  stock: StockLike,
  context: ReversalContext,
) {
  if (entry.type === 'Reversal') {
    throw new LedgerReversalError('Transaksi reversal tidak dapat dibalik lagi.', 409)
  }

  if (entry.type === 'Collect Pickup') {
    const queue = context.queue
    if (!queue) {
      if (context.scanEventTrace === 'matched') {
        throw new LedgerReversalError(
          'Pickup stok-only tercatat pada KanbanScanEvent, tetapi tanpa antrean. Reversal otomatis diblokir; rekonsiliasi manual wajib diotorisasi Admin.',
          409,
        )
      }
      if (context.scanEventTrace === 'mismatch') {
        throw new LedgerReversalError(
          'KanbanScanEvent tidak cocok dengan SCAN, Part Number, kuantitas, atau antrean. Lakukan rekonsiliasi manual yang diotorisasi Admin.',
          409,
        )
      }
      if (context.scanEventTrace === 'ambiguous') {
        throw new LedgerReversalError(
          'KanbanScanEvent untuk transaksi Collect Pickup ambigu. Lakukan rekonsiliasi manual yang diotorisasi Admin.',
          409,
        )
      }
      throw new LedgerReversalError(
        'Antrean dan KanbanScanEvent untuk transaksi Collect Pickup tidak ditemukan. Lakukan rekonsiliasi manual yang diotorisasi Admin.',
        409,
      )
    }
    if (!queue.archived) {
      throw new LedgerReversalError(
        'Antrean terkait belum dibatalkan. Batalkan antrean sebelum membalik pengambilan stok.',
        409,
      )
    }
    if (queue.printedQty > 0 || queue.printStatus === 'printed') {
      throw new LedgerReversalError(
        'Antrean terkait sudah dicetak. Reversal otomatis diblokir; lakukan rekonsiliasi manual.',
        409,
      )
    }
    if (queue.printStatus === 'printing' || queue.printStatus === 'unknown') {
      throw new LedgerReversalError(
        'Hasil cetak antrean belum pasti. Selesaikan status cetak sebelum reversal.',
        409,
      )
    }
  } else if (entry.type === 'Store In') {
    const job = context.job
    if (!job) {
      throw new LedgerReversalError(
        'Job cetak terkait transaksi Store In tidak ditemukan. Lakukan rekonsiliasi manual.',
        409,
      )
    }
    if (job.spoolStatus !== 'spooled') {
      throw new LedgerReversalError(
        'Hasil cetak belum pasti atau belum dikonfirmasi spooler. Reversal diblokir.',
        409,
      )
    }
  } else if (entry.type !== 'Adjustment' && entry.type !== 'Opening') {
    throw new LedgerReversalError(
      `Transaksi bertipe ${entry.type} memerlukan rekonsiliasi manual dan tidak dapat dibalik otomatis.`,
      409,
    )
  }

  return planStockChange(entry, stock)
}

async function performLedgerReversal(
  client: LedgerReversalClient,
  id: string,
  actorName: string,
  reason: string,
) {
  // A stable advisory lock makes repeated clicks serialize before any state is read.
  const lockKey = `ledger-reversal:${id.replace(/[^A-Za-z0-9_-]/g, '')}`
  await client.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('${lockKey}'))`)

  const entry = await client.ledgerEntry.findUnique({ where: { id } })
  if (!entry) {
    throw new LedgerReversalError('Transaksi tidak ditemukan.', 404)
  }

  const existing = await client.ledgerEntry.findFirst({
    where: { partNumber: entry.partNumber, reference: `REVERSAL:${id}` },
  })
  if (existing) {
    throw new LedgerReversalError('Transaksi ini sudah pernah dibalik.', 409)
  }

  const stock = await client.stockItem.findUnique({ where: { partNumber: entry.partNumber } })
  if (!stock) {
    throw new LedgerReversalError(`Stock item ${entry.partNumber} tidak ditemukan.`, 400)
  }

  const context: ReversalContext = {}
  if (entry.type === 'Collect Pickup') {
    const kanbanId = referenceId(entry.reference, 'SCAN')
    const queue = kanbanId
      ? await client.queueItem.findFirst({ where: { kanbanId } })
      : null
    context.queue = queue
    if (!queue) {
      const events = kanbanId
        ? await client.kanbanScanEvent.findMany({
            where: { kanbanId },
            select: { partNumber: true, qtyPcs: true, queueItemId: true },
          })
        : []
      context.scanEventTrace = events.length === 0
        ? 'missing'
        : events.length > 1
          ? 'ambiguous'
          : events[0].partNumber === entry.partNumber &&
              events[0].qtyPcs === Math.abs(entry.qty) &&
              entry.qty < 0 &&
              events[0].queueItemId === null
            ? 'matched'
            : 'mismatch'
    }
  } else if (entry.type === 'Store In') {
    const printJobId = referenceId(entry.reference, 'PRINT')
    const job = printJobId
      ? await client.queuePrintJob.findUnique({ where: { id: printJobId } })
      : null
    context.job = job
  }

  const plan = planLedgerReversal(entry, stock, context)

  const moved = await client.stockItem.updateMany({
    where: {
      partNumber: entry.partNumber,
      ...(plan.delta < 0 ? { store: { gte: -plan.delta } } : {}),
    },
    data: { store: { increment: plan.delta } },
  })
  if (moved.count === 0) {
    throw new LedgerReversalError(
      `Stok ${entry.partNumber} tidak cukup untuk membalik transaksi ${entry.id}.`,
      400,
    )
  }

  const current = await client.stockItem.findUniqueOrThrow({
    where: { partNumber: entry.partNumber },
  })
  await client.stockItem.update({
    where: { partNumber: entry.partNumber },
    data: { status: stockStatus(current.store, stock.safetyStock, stock.maxStore) },
  })

  const created = await client.ledgerEntry.create({
    data: {
      partNumber: entry.partNumber,
      type: 'Reversal',
      qty: plan.delta,
      balance: current.store,
      location: entry.location,
      reference: `REVERSAL:${id}`,
      user: actorName,
    },
  })

  await client.auditLog.create({
    data: {
      title: `Transaction reversal ${id}`,
      detail: `${entry.partNumber} · qty ${entry.qty > 0 ? '+' : ''}${entry.qty} dibalik · alasan: ${reason} · oleh ${actorName}`,
      type: 'transaction-reversal',
    },
  })

  return {
    ok: true,
    id,
    reversalId: created.id,
    partNumber: entry.partNumber,
    store: current.store,
  }
}

export function reverseLedgerTransaction(
  runner: LedgerReversalRunner,
  id: string,
  actorName: string,
  reason: string,
) {
  return runner.$transaction((tx) => performLedgerReversal(tx, id, actorName, reason))
}
