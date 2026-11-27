import { stockStatus } from './stock.js'

interface LedgerEntryLike {
  id: string
  partNumber: string
  qty: number
  time: Date
  createdAt: Date
}

interface StockLike {
  store: number
  safetyStock: number
  maxStore: number
}

export interface LedgerDeletionClient {
  ledgerEntry: {
    findUnique(args: { where: { id: string } }): Promise<LedgerEntryLike | null>
    delete(args: any): Promise<unknown>
    updateMany(args: any): Promise<unknown>
  }
  stockItem: {
    findUnique(args: { where: { partNumber: string } }): Promise<StockLike | null>
    findUniqueOrThrow(args: { where: { partNumber: string } }): Promise<StockLike>
    updateMany(args: any): Promise<{ count: number }>
    update(args: any): Promise<unknown>
  }
  auditLog: {
    create(args: any): Promise<unknown>
  }
}

interface LedgerDeletionRunner {
  $transaction<T>(fn: (tx: LedgerDeletionClient) => Promise<T>): Promise<T>
}

export class LedgerDeletionError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
  }
}

export function planLedgerDeletion(
  entry: Pick<LedgerEntryLike, 'id' | 'partNumber' | 'qty'>,
  stock: StockLike,
) {
  const store = stock.store - entry.qty
  if (store < 0) {
    throw new Error(`Stok ${entry.partNumber} tidak cukup untuk membatalkan transaksi ${entry.id}.`)
  }
  return {
    store,
    status: stockStatus(store, stock.safetyStock, stock.maxStore),
    balanceDelta: -entry.qty,
  }
}

async function performLedgerDeletion(
  client: LedgerDeletionClient,
  id: string,
  actorName: string,
) {
  const entry = await client.ledgerEntry.findUnique({ where: { id } })
  if (!entry) {
    throw new LedgerDeletionError('Transaksi tidak ditemukan.', 404)
  }

  const stock = await client.stockItem.findUnique({ where: { partNumber: entry.partNumber } })
  if (!stock) {
    throw new LedgerDeletionError(`Stock item ${entry.partNumber} tidak ditemukan.`, 400)
  }

  let delta: number
  try {
    delta = planLedgerDeletion(entry, stock).balanceDelta
  } catch (error) {
    throw new LedgerDeletionError((error as Error).message, 400)
  }

  const moved = await client.stockItem.updateMany({
    where: {
      partNumber: entry.partNumber,
      ...(delta < 0 ? { store: { gte: -delta } } : {}),
    },
    data: { store: { increment: delta } },
  })
  if (moved.count === 0) {
    throw new LedgerDeletionError(
      `Stok ${entry.partNumber} tidak cukup untuk membatalkan transaksi ${entry.id}.`,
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
  await client.ledgerEntry.delete({ where: { id } })
  await client.ledgerEntry.updateMany({
    where: {
      partNumber: entry.partNumber,
      OR: [
        { time: { gt: entry.time } },
        { time: entry.time, createdAt: { gt: entry.createdAt } },
      ],
    },
    data: { balance: { increment: delta } },
  })
  await client.auditLog.create({
    data: {
      title: `Delete transaction ${entry.id}`,
      detail: `${entry.partNumber} · qty ${entry.qty > 0 ? '+' : ''}${entry.qty} · dibatalkan oleh ${actorName}`,
      type: 'transaction-delete',
    },
  })

  return { ok: true, id, partNumber: entry.partNumber, store: current.store }
}

export function deleteLedgerTransaction(
  runner: LedgerDeletionRunner,
  id: string,
  actorName: string,
) {
  return runner.$transaction((tx) => performLedgerDeletion(tx, id, actorName))
}
