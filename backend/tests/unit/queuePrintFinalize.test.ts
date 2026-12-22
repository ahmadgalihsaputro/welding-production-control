import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PrintFinalizeConflictError,
  finalizeQueuePrint,
  type FinalizeQueuePrintInput,
} from '../../src/modules/printing/queuePrint.js'

interface FakeCalls {
  jobUpdates: number
  stockUpdates: number
  ledgerCreates: number
  auditCreates: number
}

function makeTx(options: {
  jobAlreadyFinalized?: boolean
  queueItemChanged?: boolean
  stockMissing?: boolean
  nextPrintedQty?: number
}) {
  const calls: FakeCalls = { jobUpdates: 0, stockUpdates: 0, ledgerCreates: 0, auditCreates: 0 }
  let jobStatus = 'sending'
  const stock = {
    partNumber: 'PN-1',
    store: 5,
    safetyStock: 1,
    maxStore: 10,
    location: 'AS-01',
  }
  const tx = {
    queuePrintJob: {
      updateMany: async () => {
        calls.jobUpdates += 1
        if (options.jobAlreadyFinalized) return { count: 0 }
        jobStatus = 'spooled'
        return { count: 1 }
      },
      findUniqueOrThrow: async () => ({ id: 'job-1', spoolStatus: jobStatus, createdAt: new Date('2026-12-04T01:00:00Z') }),
    },
    queueItem: {
      updateMany: async ({ data }: { data: { printedQty: number; printStatus: string } }) => {
        if (options.queueItemChanged) return { count: 0 }
        return { count: 1 }
      },
    },
    stockItem: {
      updateMany: async () => {
        if (options.stockMissing) return { count: 0 }
        calls.stockUpdates += 1
        stock.store += 2
        return { count: 1 }
      },
      findUnique: async () => (options.stockMissing ? null : stock),
      findUniqueOrThrow: async () => stock,
      update: async () => stock,
    },
    ledgerEntry: {
      create: async () => {
        calls.ledgerCreates += 1
        return { id: 'ledger-1' }
      },
    },
    auditLog: {
      create: async () => {
        calls.auditCreates += 1
        return { id: 'audit-1' }
      },
    },
  }
  return { tx: tx as unknown as Parameters<typeof finalizeQueuePrint>[0], calls }
}

const input = (overrides: Partial<FinalizeQueuePrintInput['queueItem']> = {}): FinalizeQueuePrintInput => ({
  queueItem: {
    id: 'qi-1',
    partNumber: 'PN-1',
    type: 'Assy',
    line: 'Robot G',
    process: 'Assy',
    taken: 10,
    printedQty: 0,
    ...overrides,
  },
  printJob: { id: 'job-1' },
  labelQuantity: 2,
  printer: 'Epson L360',
  user: { id: 'u-1', name: 'Operator' },
})

test('finalized spool job stores exactly one label quantity and writes one ledger', async () => {
  const { tx, calls } = makeTx({})
  await finalizeQueuePrint(tx, input())
  assert.equal(calls.stockUpdates, 1)
  assert.equal(calls.ledgerCreates, 1)
  assert.equal(calls.auditCreates, 1)
})

test('replayed finalization never adds stock twice', async () => {
  const { tx, calls } = makeTx({ jobAlreadyFinalized: true })
  await assert.rejects(() => finalizeQueuePrint(tx, input()), PrintFinalizeConflictError)
  assert.equal(calls.stockUpdates, 0)
  assert.equal(calls.ledgerCreates, 0)
})

test('concurrent queue item change aborts before stock movement', async () => {
  const { tx, calls } = makeTx({ queueItemChanged: true })
  await assert.rejects(() => finalizeQueuePrint(tx, input()), PrintFinalizeConflictError)
  assert.equal(calls.stockUpdates, 0)
  assert.equal(calls.ledgerCreates, 0)
})

test('missing stock item rejects the finalization instead of silently skipping stock', async () => {
  const { tx } = makeTx({ stockMissing: true })
  await assert.rejects(() => finalizeQueuePrint(tx, input()), /tidak ditemukan/)
})
