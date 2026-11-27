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
    update(args: any): Promise<unknown>
  }
  auditLog: {
    create(args: any): Promise<unknown>
  }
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

export async function deleteLedgerTransaction(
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

  let plan
  try {
    plan = planLedgerDeletion(entry, stock)
  } catch (error) {
    throw new LedgerDeletionError((error as Error).message, 400)
  }

  await client.ledgerEntry.delete({ where: { id } })
  await client.stockItem.update({
    where: { partNumber: entry.partNumber },
    data: { store: plan.store, status: plan.status },
  })
  await client.ledgerEntry.updateMany({
    where: {
      partNumber: entry.partNumber,
      OR: [
        { time: { gt: entry.time } },
        { time: entry.time, createdAt: { gt: entry.createdAt } },
      ],
    },
    data: { balance: { decrement: entry.qty } },
  })
  await client.auditLog.create({
    data: {
      title: `Delete transaction ${entry.id}`,
      detail: `${entry.partNumber} · qty ${entry.qty > 0 ? '+' : ''}${entry.qty} · dibatalkan oleh ${actorName}`,
      type: 'transaction-delete',
    },
  })

  return { ok: true, id, partNumber: entry.partNumber, store: plan.store }
}
