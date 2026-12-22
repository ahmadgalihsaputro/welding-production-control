import assert from 'node:assert/strict'
import { test } from 'node:test'

const {
  planLedgerReversal,
  reverseLedgerTransaction,
  LedgerReversalError,
} = await import('../../src/modules/report/ledgerReversal.js')

const baseEntry = {
  id: 'l-1',
  partNumber: 'P-1',
  qty: 25,
  time: new Date('2026-11-27T01:00:00Z'),
  createdAt: new Date('2026-11-27T01:00:00Z'),
  type: 'Adjustment',
  reference: 'Koreksi stok',
  location: 'R01-A-1',
}

const stock = { store: 40, safetyStock: 5, maxStore: 100 }
const archivedQueue = { archived: true, printedQty: 0, printStatus: 'pending' }
const spooledJob = { spoolStatus: 'spooled' }

function makeClient(options: {
  entry?: typeof baseEntry
  existingReversal?: { id: string } | null
  storeAfterMove?: number
  stockMoveCount?: number
  queue?: typeof archivedQueue | null
  job?: { spoolStatus: string } | null
  scanEvents?: Array<{ partNumber: string; qtyPcs: number; queueItemId: string | null }>
} = {}) {
  const calls: Array<{ name: string; args: unknown }> = []
  const tx = {
    $executeRawUnsafe: async (...args: unknown[]) => {
      calls.push({ name: 'lock', args })
      return 1
    },
    ledgerEntry: {
      findUnique: async () => options.entry ?? baseEntry,
      findFirst: async () => options.existingReversal ?? null,
      create: async (args: unknown) => {
        calls.push({ name: 'ledger-create', args })
        return { id: 'rev-1' }
      },
      delete: async () => {
        calls.push({ name: 'ledger-delete', args: {} })
      },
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
    queueItem: {
      findFirst: async () => options.queue ?? null,
    },
    kanbanScanEvent: {
      findMany: async (args: unknown) => {
        calls.push({ name: 'scan-event-findMany', args })
        return options.scanEvents ?? []
      },
    },
    queuePrintJob: {
      findUnique: async () => options.job ?? null,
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
  return { calls, runner }
}

test('reversal of a positive adjustment lowers stock by the same quantity', () => {
  assert.deepEqual(planLedgerReversal(baseEntry, stock, {}), {
    store: 15,
    status: 'safe',
    delta: -25,
  })
})

test('reversal of a negative adjustment adds stock back', () => {
  assert.deepEqual(
    planLedgerReversal({ ...baseEntry, qty: -10 }, stock, {}),
    { store: 50, status: 'safe', delta: 10 },
  )
})

test('reversal rejects resulting negative stock', () => {
  assert.throws(
    () => planLedgerReversal({ ...baseEntry, qty: 50 }, stock, {}),
    /Stok P-1 tidak cukup untuk membalik transaksi l-1\./,
  )
})

test('reversal entries cannot be reversed again', () => {
  assert.throws(
    () => planLedgerReversal({ ...baseEntry, type: 'Reversal' }, stock, {}),
    (error: unknown) => error instanceof LedgerReversalError && error.status === 409,
  )
})

test('collect pickup reversal requires the linked queue to be archived and unprinted', () => {
  const collect = { ...baseEntry, type: 'Collect Pickup', reference: 'SCAN:K-1', qty: -25 }
  assert.throws(
    () => planLedgerReversal(collect, stock, { queue: { archived: false, printedQty: 0, printStatus: 'pending' } }),
    /belum dibatalkan/i,
  )
  assert.throws(
    () => planLedgerReversal(collect, stock, { queue: { archived: true, printedQty: 25, printStatus: 'printed' } }),
    /sudah dicetak/i,
  )
  assert.throws(
    () => planLedgerReversal(collect, stock, { queue: { archived: true, printedQty: 0, printStatus: 'unknown' } }),
    /cetak/i,
  )
  assert.throws(() => planLedgerReversal(collect, stock, { queue: null }), /rekonsiliasi/i)
  assert.deepEqual(planLedgerReversal(collect, stock, { queue: archivedQueue }), {
    store: 65,
    status: 'safe',
    delta: 25,
  })
})

test('stock-only pickup matches one scan event but remains blocked for manual reconciliation', async () => {
  const entry = { ...baseEntry, type: 'Collect Pickup', reference: 'SCAN:K-1', qty: -25 }
  const { calls, runner } = makeClient({
    entry,
    scanEvents: [{ partNumber: 'P-1', qtyPcs: 25, queueItemId: null }],
  })

  await assert.rejects(
    () => reverseLedgerTransaction(runner as never, entry.id, 'Admin', 'Salah input'),
    /Pickup stok-only tercatat.*rekonsiliasi manual/i,
  )

  const lookup = calls.find((call) => call.name === 'scan-event-findMany')?.args
  assert.deepEqual(lookup, {
    where: { kanbanId: 'K-1' },
    select: { partNumber: true, qtyPcs: true, queueItemId: true },
  })
  assert.equal(calls.some((call) => call.name === 'stock-move'), false)
  assert.equal(calls.some((call) => call.name === 'ledger-create'), false)
  assert.equal(calls.some((call) => call.name === 'audit'), false)
})

test('missing, mismatched, or ambiguous scan events stay manual and never infer by part number', async () => {
  const entry = { ...baseEntry, type: 'Collect Pickup', reference: 'SCAN:K-1', qty: -25 }
  const cases = [
    { scanEvents: [], message: /KanbanScanEvent.*tidak ditemukan/i },
    {
      scanEvents: [{ partNumber: 'P-2', qtyPcs: 25, queueItemId: null }],
      message: /tidak cocok/i,
    },
    {
      scanEvents: [{ partNumber: 'P-1', qtyPcs: 20, queueItemId: null }],
      message: /tidak cocok/i,
    },
    {
      scanEvents: [{ partNumber: 'P-1', qtyPcs: 25, queueItemId: 'QUEUE-1' }],
      message: /tidak cocok/i,
    },
    {
      scanEvents: [
        { partNumber: 'P-1', qtyPcs: 25, queueItemId: null },
        { partNumber: 'P-1', qtyPcs: 25, queueItemId: null },
      ],
      message: /ambigu/i,
    },
  ]

  for (const scenario of cases) {
    const { calls, runner } = makeClient({ entry, scanEvents: scenario.scanEvents })
    await assert.rejects(
      () => reverseLedgerTransaction(runner as never, entry.id, 'Admin', 'Salah input'),
      scenario.message,
    )
    assert.deepEqual(
      calls.find((call) => call.name === 'scan-event-findMany')?.args,
      {
        where: { kanbanId: 'K-1' },
        select: { partNumber: true, qtyPcs: true, queueItemId: true },
      },
    )
    assert.equal(calls.some((call) => call.name === 'stock-move'), false)
  }
})

test('store in reversal requires a confirmed spooled print job', () => {
  const storeIn = { ...baseEntry, type: 'Store In', reference: 'PRINT:PR-1' }
  assert.throws(() => planLedgerReversal(storeIn, stock, { job: null }), /rekonsiliasi/i)
  assert.throws(
    () => planLedgerReversal(storeIn, stock, { job: { spoolStatus: 'sending' } }),
    /belum pasti|dikonfirmasi/i,
  )
  assert.throws(
    () => planLedgerReversal(storeIn, stock, { job: { spoolStatus: 'unknown' } }),
    /belum pasti|dikonfirmasi/i,
  )
  assert.deepEqual(planLedgerReversal(storeIn, stock, { job: spooledJob }), {
    store: 15,
    status: 'safe',
    delta: -25,
  })
})

test('supplier stock movements require manual reconciliation', () => {
  assert.throws(
    () => planLedgerReversal({ ...baseEntry, type: 'Supply Issue', reference: 'MR-1' }, stock, {}),
    /rekonsiliasi/i,
  )
})

test('reversal creates a new ledger row and never deletes the original', async () => {
  const { calls, runner } = makeClient()

  const result = await reverseLedgerTransaction(runner as never, 'l-1', 'Admin', 'Salah input')

  assert.deepEqual(result, { ok: true, id: 'l-1', reversalId: 'rev-1', partNumber: 'P-1', store: 15 })
  assert.deepEqual(calls.map((call) => call.name), [
    'transaction',
    'lock',
    'stock-move',
    'stock-status',
    'ledger-create',
    'audit',
  ])
  assert.ok(!calls.some((call) => call.name === 'ledger-delete'))
})

test('reversal writes an opposite signed row that references the original', async () => {
  const { calls, runner } = makeClient()

  await reverseLedgerTransaction(runner as never, 'l-1', 'Admin', 'Salah input')

  const created = calls.find((call) => call.name === 'ledger-create')?.args as {
    data: Record<string, unknown>
  }
  assert.equal(created.data.type, 'Reversal')
  assert.equal(created.data.qty, -25)
  assert.equal(created.data.reference, 'REVERSAL:l-1')
  assert.equal(created.data.balance, 15)
  assert.equal(created.data.user, 'Admin')
})

test('reversal is rejected when the original already has a reversal row', async () => {
  const { calls, runner } = makeClient({ existingReversal: { id: 'rev-existing' } })

  await assert.rejects(
    () => reverseLedgerTransaction(runner as never, 'l-1', 'Admin', 'Salah input'),
    (error: unknown) => error instanceof LedgerReversalError && error.status === 409,
  )
  assert.deepEqual(calls.map((call) => call.name), ['transaction', 'lock'])
})

test('reversal uses an advisory lock so double clicks serialize', async () => {
  const { calls, runner } = makeClient()

  await reverseLedgerTransaction(runner as never, 'l-1', 'Admin', 'Salah input')

  const lock = calls.find((call) => call.name === 'lock')?.args as unknown[]
  assert.match(String(lock[0]), /ledger-reversal:l-1/)
})

test('reversal records the admin name and reason in the audit log', async () => {
  const { calls, runner } = makeClient()

  await reverseLedgerTransaction(runner as never, 'l-1', 'Admin', 'Salah input')

  const audit = JSON.stringify(calls.find((call) => call.name === 'audit')?.args)
  assert.match(audit, /Admin/)
  assert.match(audit, /Salah input/)
  assert.match(audit, /transaction-reversal/)
})

test('reversal rejects a stale stock write without later side effects', async () => {
  const { calls, runner } = makeClient({ stockMoveCount: 0 })

  await assert.rejects(
    () => reverseLedgerTransaction(runner as never, 'l-1', 'Admin', 'Salah input'),
    /Stok P-1 tidak cukup/,
  )
  assert.deepEqual(calls.map((call) => call.name), ['transaction', 'lock', 'stock-move'])
})
