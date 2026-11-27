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

test('planLedgerDeletion reverses a positive ledger row', () => {
  assert.deepEqual(
    planLedgerDeletion(
      { id: 'l-1', partNumber: 'P-1', qty: 25 },
      { store: 40, safetyStock: 5, maxStore: 100 },
    ),
    { store: 15, status: 'safe', balanceDelta: -25 },
  )
})

test('deleteLedgerTransaction deletes the row, reverses stock, rebalances later rows, and audits', async () => {
  const calls: Array<{ name: string; args: unknown }> = []
  const client = {
    ledgerEntry: {
      findUnique: async () => entry,
      delete: async (args: unknown) => calls.push({ name: 'delete', args }),
      updateMany: async (args: unknown) => calls.push({ name: 'rebalance', args }),
    },
    stockItem: {
      findUnique: async () => stock,
      update: async (args: unknown) => calls.push({ name: 'stock', args }),
    },
    auditLog: {
      create: async (args: unknown) => calls.push({ name: 'audit', args }),
    },
  }

  const result = await deleteLedgerTransaction(client as never, 'l-1', 'Admin')

  assert.deepEqual(result, { ok: true, id: 'l-1', partNumber: 'P-1', store: 15 })
  assert.deepEqual(calls.map((call) => call.name), ['delete', 'stock', 'rebalance', 'audit'])
  assert.deepEqual(calls[0].args, { where: { id: 'l-1' } })
  assert.deepEqual(calls[1].args, {
    where: { partNumber: 'P-1' },
    data: { store: 15, status: 'safe' },
  })
  assert.deepEqual(calls[2].args, {
    where: {
      partNumber: 'P-1',
      OR: [
        { time: { gt: entry.time } },
        { time: entry.time, createdAt: { gt: entry.createdAt } },
      ],
    },
    data: { balance: { decrement: 25 } },
  })
  const audit = JSON.stringify(calls[3].args)
  assert.match(audit, /Delete transaction l-1/)
  assert.match(audit, /P-1/)
  assert.match(audit, /25/)
  assert.match(audit, /Admin/)
  assert.match(audit, /transaction-delete/)
})

test('deleteLedgerTransaction rejects a negative resulting stock without side effects', async () => {
  const calls: Array<{ name: string; args: unknown }> = []
  const client = {
    ledgerEntry: {
      findUnique: async () => ({ ...entry, qty: 50 }),
      delete: async (args: unknown) => calls.push({ name: 'delete', args }),
      updateMany: async (args: unknown) => calls.push({ name: 'rebalance', args }),
    },
    stockItem: {
      findUnique: async () => stock,
      update: async (args: unknown) => calls.push({ name: 'stock', args }),
    },
    auditLog: {
      create: async (args: unknown) => calls.push({ name: 'audit', args }),
    },
  }

  await assert.rejects(
    () => deleteLedgerTransaction(client as never, 'l-1', 'Admin'),
    /Stok P-1 tidak cukup untuk membatalkan transaksi l-1\./,
  )
  assert.deepEqual(calls, [])
})
