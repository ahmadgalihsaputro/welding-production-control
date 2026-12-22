// Uji konkurensi dengan database PostgreSQL nyata. Guard wajib di import pertama.
import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { applyStockMovement } from '../../src/shared/stock.js'
const { prisma } = await import('../../src/shared/prisma.js')
import {
  activeBackendCount,
  cleanupStage2,
  cleanupStage2Data,
  createStock,
  createTestUser,
  part,
  readState,
  tokenFor,
} from '../helpers/stage2Fixtures.js'
import { adjust, startStage2Server } from '../helpers/stage2Server.js'

let baseUrl = ''
let closeServer: () => Promise<void> = async () => {}
let adminToken = ''

before(async () => {
  const server = await startStage2Server()
  baseUrl = server.baseUrl
  closeServer = server.close
  const admin = await createTestUser('admin', 'admin-concurrency')
  adminToken = tokenFor(admin.id)
})

beforeEach(async () => {
  await cleanupStage2Data()
})

after(async () => {
  await cleanupStage2()
  await closeServer()
  await prisma.$disconnect()
})

function sumQty(ledgers: Array<{ qty: number }>) {
  return ledgers.reduce((total, entry) => total + entry.qty, 0)
}

test('A. dua adjustment bersamaan pada stock item yang sama', async () => {
  const pn = part('CONC-A')
  await createStock(pn, 100)

  const [first, second] = await Promise.all([
    adjust(baseUrl, adminToken, { partNumber: pn, newStore: 120, reason: 'concurrent A1' }),
    adjust(baseUrl, adminToken, { partNumber: pn, newStore: 80, reason: 'concurrent A2' }),
  ])

  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.equal(second.status, 200, JSON.stringify(second.body))

  const state = await readState(pn)
  assert.equal(state.ledger.length, 2, 'dua adjustment harus menghasilkan dua ledger')
  assert.equal(state.audit.length, 2, 'dua adjustment harus menghasilkan dua audit')
  assert.equal(state.ledger[1].balance, state.store, 'balance ledger terakhir = store')
  assert.equal(
    state.ledger[0].balance + state.ledger[1].qty,
    state.ledger[1].balance,
    'balance ledger berurutan konsisten',
  )
  assert.equal(sumQty(state.ledger), (state.store ?? 0) - 100, 'jumlah delta = selisih saldo')
  assert.ok([120, 80].includes(state.store ?? -1), `saldo akhir harus salah satu target, dapat ${state.store}`)
  assert.ok(
    state.ledger.every((entry) => entry.type === 'Adjustment'),
    'semua ledger bertipe Adjustment',
  )

  const backends = await activeBackendCount()
  assert.ok(backends >= 2, `harus ada minimal dua koneksi PostgreSQL nyata, dapat ${backends}`)
})

test('B. dua request key sama payload sama', async () => {
  const pn = part('CONC-B')
  await createStock(pn, 100)
  const key = 's2-conc-b-key'
  const body = { partNumber: pn, newStore: 120, reason: 'concurrent B', idempotencyKey: key }

  const results = await Promise.all([adjust(baseUrl, adminToken, body), adjust(baseUrl, adminToken, body)])
  const statuses = results.map((r) => r.status).sort()
  assert.deepEqual(statuses, [200, 409], JSON.stringify(results.map((r) => r.body)))

  const conflict = results.find((r) => r.status === 409)
  assert.equal(conflict?.body?.code, 'DUPLICATE_SAME_OPERATION')

  const state = await readState(pn)
  assert.equal(state.store, 120)
  assert.equal(state.ledger.length, 1, 'duplikat tidak boleh menambah ledger')
  assert.equal(state.audit.length, 1, 'duplikat tidak boleh menambah audit')
})

test('C. dua request key sama payload berbeda', async () => {
  const pn = part('CONC-C')
  await createStock(pn, 100)
  const key = 's2-conc-c-key'

  const results = await Promise.all([
    adjust(baseUrl, adminToken, { partNumber: pn, newStore: 120, reason: 'concurrent C1', idempotencyKey: key }),
    adjust(baseUrl, adminToken, { partNumber: pn, newStore: 130, reason: 'concurrent C2', idempotencyKey: key }),
  ])
  const statuses = results.map((r) => r.status).sort()
  assert.deepEqual(statuses, [200, 409], JSON.stringify(results.map((r) => r.body)))

  const conflict = results.find((r) => r.status === 409)
  assert.equal(conflict?.body?.code, 'IDEMPOTENCY_CONFLICT')

  const winner = results.find((r) => r.status === 200)
  const state = await readState(pn)
  assert.ok([120, 130].includes(state.store ?? -1))
  assert.equal(state.ledger.length, 1, 'konflik tidak boleh menambah ledger')
  assert.equal(state.audit.length, 1, 'konflik tidak boleh menambah audit')
  assert.ok(winner)
})

test('D. key sama untuk dua part number berbeda (gap idempotency global)', async () => {
  const p1 = part('CONC-D1')
  const p2 = part('CONC-D2')
  await createStock(p1, 100)
  await createStock(p2, 100)
  const key = 's2-conc-d-shared-key'

  const results = await Promise.all([
    adjust(baseUrl, adminToken, { partNumber: p1, newStore: 120, reason: 'concurrent D1', idempotencyKey: key }),
    adjust(baseUrl, adminToken, { partNumber: p2, newStore: 220, reason: 'concurrent D2', idempotencyKey: key }),
  ])
  const successCount = results.filter((r) => r.status === 200).length

  const s1 = await readState(p1)
  const s2 = await readState(p2)
  assert.equal(s1.ledger.length + s2.ledger.length, successCount, 'ledger hanya untuk request sukses')
  assert.equal(s1.audit.length + s2.audit.length, successCount, 'audit hanya untuk request sukses')
  if (results[0].status === 200) assert.equal(s1.store, 120)
  if (results[1].status === 200) assert.equal(s2.store, 220)

  if (successCount === 2) {
    // Perilaku aktual: tidak ada unique constraint global, jadi kedua part lolos.
    // Ini gap yang sudah diketahui, bukan kelulusan jaminan idempotency global.
    console.log('[KNOWN GAP] key yang sama dipakai dua part berbeda: kedua request sukses (double apply)')
  } else {
    console.log(`[KNOWN GAP] key lintas part sudah tertolak oleh implementasi saat ini (${successCount} sukses)`)
  }
})

test('E. request sukses lalu retry karena respons hilang', async () => {
  const pn = part('CONC-E')
  await createStock(pn, 100)
  const body = { partNumber: pn, newStore: 120, reason: 'concurrent E retry', idempotencyKey: 's2-conc-e-key' }

  const first = await adjust(baseUrl, adminToken, body)
  assert.equal(first.status, 200)

  // Anggap respons pertama hilang: kirim ulang payload dan key yang sama.
  const retry = await adjust(baseUrl, adminToken, body)
  assert.equal(retry.status, 409)
  assert.equal(retry.body?.code, 'DUPLICATE_SAME_OPERATION')

  const state = await readState(pn)
  assert.equal(state.store, 120)
  assert.equal(state.ledger.length, 1, 'retry tidak boleh menambah ledger')
})

test('F1. transaksi gagal sebelum movement tidak meninggalkan jejak', async () => {
  const pn = part('CONC-F1')
  await createStock(pn, 100)

  const response = await adjust(baseUrl, adminToken, {
    partNumber: pn,
    qty: -150,
    reason: 'concurrent F1 negative',
  })
  assert.equal(response.status, 400)

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
  assert.equal(state.audit.length, 0)
})

test('F2. rollback setelah movement menghapus stok dan ledger', async () => {
  const pn = part('CONC-F2')
  await createStock(pn, 100)

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await applyStockMovement(tx, {
        partNumber: pn,
        delta: 5,
        type: 'Adjustment',
        reference: 'forced rollback',
        user: 'Stage2 rollback',
      })
      throw new Error('forced failure after movement')
    }),
  )

  const state = await readState(pn)
  assert.equal(state.store, 100, 'stok harus kembali seperti semula')
  assert.equal(state.ledger.length, 0, 'ledger tidak boleh tersisa')
})
