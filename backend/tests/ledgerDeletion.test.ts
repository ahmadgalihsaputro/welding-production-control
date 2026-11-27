import assert from 'node:assert/strict'
import { test } from 'node:test'

const { planLedgerDeletion, deleteLedgerTransaction } = await import('../src/lib/ledgerDeletion.js')

const entry = {
  id: 'l-1',
  partNumber: 'P-1',
  qty: 25,
  time: new Date('2026-11-27T01:00:00Z'),
  createdAt: new Date('2026-11-27T01:00:00Z'),
}

const stock = { store: 40, safetyStock: 5, maxStore: 100 }

function makeClient(options: { ledgerEntry?: typeof entry; storeAfterMove?: number; stockMoveCount?: number } = {}) {
  const currentEntry = options.ledgerEntry ?? entry
  const calls: Array<{ name: string; args: unknown }> = []
  const tx = {
    ledgerEntry: {
      findUnique: async () => currentEntry,
      delete: async (args: unknown) => calls.push({ name: 'delete', args }),
      updateMany: async (args: unknown) => calls.push({ name: 'rebalance', args }),
    },
    stockItem: {
      findUnique: async () => stock,
      findUniqueOrThrow: async () => ({ ...stock, store: options.storeAfterMove ?? 15 }),
      updateMany: async (args: unknown) => {
        calls.push({ name: 'stock-move', args })
        return { count: options.stockMoveCount ?? 1 }
      },
      update: async (args: unknown) => calls.push({ name: 'stock-status', args }),
    },
    auditLog: {
      create: async (args: unknown) => calls.push({ name: 'audit', args }),
    },
  }
  const runner = {
    $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => {
      calls.push({ name: 'transaction', args: {} })
      return fn(tx)
    },
  }
  return { calls, runner, tx }
}

test('planLedgerDeletion reverses a positive ledger row', () => {
  assert.deepEqual(
    planLedgerDeletion(
      { id: 'l-1', partNumber: 'P-1', qty: 25 },
      { store: 40, safetyStock: 5, maxStore: 100 },
    ),
    { store: 15, status: 'safe', balanceDelta: -25 },
  )
})

test('planLedgerDeletion adds back a negative ledger row', () => {
  assert.deepEqual(
    planLedgerDeletion(
      { id: 'l-2', partNumber: 'P-1', qty: -10 },
      { store: 40, safetyStock: 5, maxStore: 100 },
    ),
    { store: 50, status: 'safe', balanceDelta: 10 },
  )
})

test('planLedgerDeletion rejects negative resulting stock', () => {
  assert.throws(
    () =>
      planLedgerDeletion(
        { id: 'l-3', partNumber: 'P-1', qty: 50 },
        { store: 40, safetyStock: 5, maxStore: 100 },
      ),
    /Stok P-1 tidak cukup untuk membatalkan transaksi l-3\./,
  )
})

test('deleteLedgerTransaction runs every write inside one transaction', async () => {
  const { calls, runner } = makeClient()

  const result = await deleteLedgerTransaction(runner as never, 'l-1', 'Admin')

  assert.deepEqual(result, { ok: true, id: 'l-1', partNumber: 'P-1', store: 15 })
  assert.equal(calls[0].name, 'transaction')
  assert.deepEqual(calls.map((call) => call.name), [
    'transaction',
    'stock-move',
    'stock-status',
    'delete',
    'rebalance',
    'audit',
  ])
})

test('deleteLedgerTransaction moves stock atomically with a store guard', async () => {
  const { calls, runner } = makeClient()

  await deleteLedgerTransaction(runner as never, 'l-1', 'Admin')

  const move = calls.find((call) => call.name === 'stock-move')
  assert.deepEqual(move?.args, {
    where: { partNumber: 'P-1', store: { gte: 25 } },
    data: { store: { increment: -25 } },
  })
  const status = calls.find((call) => call.name === 'stock-status')
  assert.deepEqual(status?.args, {
    where: { partNumber: 'P-1' },
    data: { status: 'safe' },
  })
  const rebalance = calls.find((call) => call.name === 'rebalance')
  assert.deepEqual(rebalance?.args, {
    where: {
      partNumber: 'P-1',
      OR: [
        { time: { gt: entry.time } },
        { time: entry.time, createdAt: { gt: entry.createdAt } },
      ],
    },
    data: { balance: { increment: -25 } },
  })
  const audit = JSON.stringify(calls.find((call) => call.name === 'audit')?.args)
  assert.match(audit, /Delete transaction l-1/)
  assert.match(audit, /P-1/)
  assert.match(audit, /25/)
  assert.match(audit, /Admin/)
  assert.match(audit, /transaction-delete/)
})

test('deleteLedgerTransaction adds stock back for a negative ledger row', async () => {
  const { calls, runner } = makeClient({
    ledgerEntry: { ...entry, qty: -10 },
    storeAfterMove: 50,
  })

  const result = await deleteLedgerTransaction(runner as never, 'l-1', 'Admin')

  assert.deepEqual(result, { ok: true, id: 'l-1', partNumber: 'P-1', store: 50 })
  const move = calls.find((call) => call.name === 'stock-move')
  assert.deepEqual(move?.args, {
    where: { partNumber: 'P-1' },
    data: { store: { increment: 10 } },
  })
})

test('deleteLedgerTransaction rejects a stale stock write without later side effects', async () => {
  const { calls, runner } = makeClient({ stockMoveCount: 0 })

  await assert.rejects(
    () => deleteLedgerTransaction(runner as never, 'l-1', 'Admin'),
    /Stok P-1 tidak cukup untuk membatalkan transaksi l-1\./,
  )
  assert.deepEqual(calls.map((call) => call.name), ['transaction', 'stock-move'])
})

test('deleteLedgerTransaction rejects a negative planned stock without side effects', async () => {
  const { calls, runner } = makeClient({ ledgerEntry: { ...entry, qty: 50 } })

  await assert.rejects(
    () => deleteLedgerTransaction(runner as never, 'l-1', 'Admin'),
    /Stok P-1 tidak cukup untuk membatalkan transaksi l-1\./,
  )
  assert.deepEqual(calls.map((call) => call.name), ['transaction'])
})
