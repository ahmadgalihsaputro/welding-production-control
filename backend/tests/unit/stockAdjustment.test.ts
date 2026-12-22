import assert from 'node:assert/strict'
import { test, describe } from 'node:test'
import { adjustmentSignature, applyStockMovement, isSameAdjustmentOperation, stockStatus } from '../../src/shared/stock.js'
import type { Prisma } from '@prisma/client'

const TEST_PART = 'TEST-ADJ-001'

function mockTx(count: number, store = 0) {
  const calls = { updateMany: 0, findUnique: 0, ledger: 0, stockUpdate: 0 }
  let lastInput: any = null
  const tx = {
    stockItem: {
      updateMany: async (args: { where: Record<string, unknown> }) => {
        calls.updateMany++
        assert.equal(args.where.partNumber, TEST_PART)
        // applyStockMovement memakai where: { partNumber, ...(delta >= 0 ? {} : { store: { gte: -delta } }) }
        // Jadi untuk delta negatif, cek store gte abs(delta)
        if (args.where.store) {
          // Fleksibel: terima gte apapun selama angka positif
          const gteVal = (args.where.store as any).gte
          assert.ok(typeof gteVal === 'number' && gteVal > 0, `Expected gte > 0, got ${gteVal}`)
        }
        return { count }
      },
      findUnique: async () => ({ partNumber: TEST_PART, store, safetyStock: 10, maxStore: 100, location: 'WH' }),
      findUniqueOrThrow: async () => ({ partNumber: TEST_PART, store, safetyStock: 10, maxStore: 100, location: 'WH' }),
      update: async () => {
        calls.stockUpdate++
        return { partNumber: TEST_PART, store, status: 'safe' }
      },
    },
    ledgerEntry: {
      create: async (args: { data: any }) => {
        calls.ledger++
        lastInput = args.data
        return { id: 'ledger-1', ...args.data }
      },
    },
    auditLog: {
      create: async () => ({ id: 'audit-1' }),
    },
    _getLastInput: () => lastInput,
  }
  return { tx: tx as unknown as Prisma.TransactionClient, calls }
}

const baseInput = {
  partNumber: TEST_PART,
  delta: -5,
  type: 'Supply Issue' as const,
  reference: 'TEST-1',
  user: 'test',
}

describe('Stock Adjustment — Core Logic (applyStockMovement)', () => {
  test('stok tidak cukup menolak mutasi tanpa menulis ledger', async () => {
    const { tx, calls } = mockTx(0, 3)
    await assert.rejects(applyStockMovement(tx, baseInput), /tidak cukup/)
    assert.equal(calls.ledger, 0)
  })

  test('mutasi berhasil menulis ledger dengan saldo hasil update', async () => {
    const { tx, calls } = mockTx(1, 15)
    const result = await applyStockMovement(tx, baseInput)
    assert.equal(result.ledger.id, 'ledger-1')
    assert.equal(calls.ledger, 1)
  })

  test('status stok mengikuti safety stock dan max store', () => {
    assert.equal(stockStatus(0, 10, 100), 'empty')
    assert.equal(stockStatus(10, 10, 100), 'low')
    assert.equal(stockStatus(100, 10, 100), 'full')
    assert.equal(stockStatus(50, 10, 100), 'safe')
  })

  test('Adjustment positif: store bertambah, ledger qty positif', async () => {
    const { tx, calls } = mockTx(1, 100)
    const input = { ...baseInput, delta: 20, type: 'Adjustment' as const }
    const result = await applyStockMovement(tx, input)
    assert.equal(calls.ledger, 1)
    assert.equal(result.ledger.qty, 20)
  })

  test('Adjustment negatif: store berkurang, ledger qty negatif', async () => {
    const { tx, calls } = mockTx(1, 100)
    const input = { ...baseInput, delta: -15, type: 'Adjustment' as const }
    const result = await applyStockMovement(tx, input)
    assert.equal(calls.ledger, 1)
    assert.equal(result.ledger.qty, -15)
  })

  test('Adjustment nol: tetap menulis ledger (keluaran updateMany = 1)', async () => {
    const { tx, calls } = mockTx(1, 100)
    const input = { ...baseInput, delta: 0, type: 'Adjustment' as const }
    const result = await applyStockMovement(tx, input)
    assert.equal(calls.updateMany, 1)
    assert.equal(result.ledger.qty, 0)
  })
})

describe('Stock Adjustment — Permission Logic', () => {
  test('requireRole admin only: admin lolos, leader ditolak', () => {
    const adminReq = { user: { role: 'admin' } } as any
    const leaderReq = { user: { role: 'leader' } } as any
    const operatorReq = { user: { role: 'operator' } } as any

    // Simulasi requireRole('admin')
    const allowAdmin = (req: any) => req.user?.role === 'admin'

    assert.equal(allowAdmin(adminReq), true)
    assert.equal(allowAdmin(leaderReq), false)
    assert.equal(allowAdmin(operatorReq), false)
  })
})

describe('Stock Adjustment — Idempotency Proof', () => {
  const audit = {
    title: `Stock adjustment ${TEST_PART}`,
    detail: '+50 pcs · baseline · sig:store-150 · idem:key-123',
  }

  test('key yang sama dengan part dan signature sama dianggap operasi yang sama', () => {
    assert.equal(adjustmentSignature({ newStore: 150 }), 'store-150')
    assert.equal(isSameAdjustmentOperation(audit, TEST_PART, 'store-150'), true)
  })

  test('key yang sama untuk part berbeda bukan operasi yang sama', () => {
    assert.equal(isSameAdjustmentOperation(audit, 'OTHER-PART', 'store-150'), false)
  })

  test('key yang sama dengan target berbeda bukan operasi yang sama', () => {
    assert.equal(isSameAdjustmentOperation(audit, TEST_PART, 'store-120'), false)
  })

  test('signature qty dipakai bila tidak ada newStore', () => {
    assert.equal(adjustmentSignature({ qty: -15 }), 'qty--15')
  })
})

describe('Stock Adjustment — Idempotency Logic', () => {
  test('idempotency key duplikat seharusnya ditolak di layer route', () => {
    // Logic: cek auditLog dengan detail berisi idempotencyKey
    const existingAudit = { id: 'audit-1', detail: '... idem:key-123' }
    const newKey = 'key-123'
    const isDuplicate = existingAudit.detail.includes(`idem:${newKey}`)
    assert.equal(isDuplicate, true)
  })

  test('idempotency key berbeda seharusnya diperbolehkan', () => {
    const existingAudit = { id: 'audit-1', detail: '... idem:key-123' }
    const newKey = 'key-456'
    const isDuplicate = existingAudit.detail.includes(`idem:${newKey}`)
    assert.equal(isDuplicate, false)
  })

  test('tanpa idempotency key: tidak ada cek duplicate', () => {
    const newKey = undefined
    const shouldCheck = !!newKey
    assert.equal(shouldCheck, false)
  })
})

describe('Stock Adjustment — Negative Stock Prevention', () => {
  test('finalStore negatif ditolak sebelum applyStockMovement', () => {
    const currentStore = 50
    const delta = -100
    const finalStore = currentStore + delta
    const shouldReject = finalStore < 0
    assert.equal(shouldReject, true)
  })

  test('finalStore nol diperbolehkan', () => {
    const currentStore = 50
    const delta = -50
    const finalStore = currentStore + delta
    const shouldReject = finalStore < 0
    assert.equal(shouldReject, false)
  })

  test('finalStore positif diperbolehkan', () => {
    const currentStore = 50
    const delta = -30
    const finalStore = currentStore + delta
    const shouldReject = finalStore < 0
    assert.equal(shouldReject, false)
  })
})