// HTTP E2E endpoint adjustment. Guard wajib di import pertama.
import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
const { prisma } = await import('../../src/shared/prisma.js')
import {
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
const tokens: Record<'admin' | 'leader' | 'operator', string> = {
  admin: '',
  leader: '',
  operator: '',
}
const names: Record<'admin' | 'leader' | 'operator', string> = {
  admin: '',
  leader: '',
  operator: '',
}

before(async () => {
  const server = await startStage2Server()
  baseUrl = server.baseUrl
  closeServer = server.close

  const admin = await createTestUser('admin', 'admin-http')
  const leader = await createTestUser('leader', 'leader-http')
  const operator = await createTestUser('operator_assy', 'operator-http')
  tokens.admin = tokenFor(admin.id)
  tokens.leader = tokenFor(leader.id)
  tokens.operator = tokenFor(operator.id)
  names.admin = admin.name
  names.leader = leader.name
  names.operator = operator.name
})

beforeEach(async () => {
  await cleanupStage2Data()
})

after(async () => {
  await cleanupStage2()
  await closeServer()
  await prisma.$disconnect()
})

test('1. admin berhasil melakukan stock adjustment', async () => {
  const pn = part('HTTP-ADMIN')
  await createStock(pn, 100)

  const response = await adjust(baseUrl, tokens.admin, {
    partNumber: pn,
    newStore: 130,
    reason: 'stock opname',
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))

  const state = await readState(pn)
  assert.equal(state.store, 130)
  assert.equal(state.ledger.length, 1)
  assert.equal(state.ledger[0].qty, 30)
  assert.equal(state.ledger[0].balance, 130)
  assert.equal(state.ledger[0].type, 'Adjustment')
  assert.equal(state.audit.length, 1)
})

test('2. leader mendapat 403 tanpa tulisan', async () => {
  const pn = part('HTTP-LEADER')
  await createStock(pn, 100)

  const response = await adjust(baseUrl, tokens.leader, {
    partNumber: pn,
    newStore: 130,
    reason: 'leader not allowed',
  })
  assert.equal(response.status, 403)

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
  assert.equal(state.audit.length, 0)
})

test('3. operator mendapat 403 tanpa tulisan', async () => {
  const pn = part('HTTP-OPERATOR')
  await createStock(pn, 100)

  const response = await adjust(baseUrl, tokens.operator, {
    partNumber: pn,
    newStore: 130,
    reason: 'operator not allowed',
  })
  assert.equal(response.status, 403)

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
})

test('4. input invalid ditolak', async () => {
  const pn = part('HTTP-INVALID')
  await createStock(pn, 100)

  const cases: Array<Record<string, unknown>> = [
    { newStore: 120, reason: 'tanpa part' },
    { partNumber: pn, reason: 'tanpa nilai' },
    { partNumber: pn, newStore: -5, reason: 'negatif' },
    { partNumber: pn, newStore: 1.5, reason: 'pecahan' },
    { partNumber: '', newStore: 10, reason: 'part kosong' },
    { partNumber: pn, newStore: 10, reason: '' },
  ]

  for (const body of cases) {
    const response = await adjust(baseUrl, tokens.admin, body)
    assert.equal(response.status, 422, `body ${JSON.stringify(body)} -> ${response.status}`)
  }

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
})

test('5. hasil saldo negatif ditolak', async () => {
  const pn = part('HTTP-NEGATIVE')
  await createStock(pn, 100)

  const response = await adjust(baseUrl, tokens.admin, {
    partNumber: pn,
    qty: -150,
    reason: 'melebihi stok',
  })
  assert.equal(response.status, 400)

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
  assert.equal(state.audit.length, 0)
})

test('6. delta nol tidak membuat ledger', async () => {
  const pn = part('HTTP-ZERO')
  await createStock(pn, 100)

  const response = await adjust(baseUrl, tokens.admin, {
    partNumber: pn,
    newStore: 100,
    reason: 'sama dengan sistem',
  })
  assert.equal(response.status, 400)

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
  assert.equal(state.audit.length, 0)
})

test('7. duplicate request tidak membuat ledger kedua', async () => {
  const pn = part('HTTP-DUP')
  await createStock(pn, 100)
  const body = { partNumber: pn, newStore: 110, reason: 'duplikat', idempotencyKey: 's2-http-dup-key' }

  const first = await adjust(baseUrl, tokens.admin, body)
  assert.equal(first.status, 200)
  const second = await adjust(baseUrl, tokens.admin, body)
  assert.equal(second.status, 409)
  assert.equal(second.body?.code, 'DUPLICATE_SAME_OPERATION')

  const state = await readState(pn)
  assert.equal(state.store, 110)
  assert.equal(state.ledger.length, 1)
  assert.equal(state.audit.length, 1)
})

test('8. payload berbeda dengan key sama ditolak sebagai konflik', async () => {
  const pn = part('HTTP-CONFLICT')
  await createStock(pn, 100)
  const key = 's2-http-conflict-key'

  const first = await adjust(baseUrl, tokens.admin, {
    partNumber: pn,
    newStore: 110,
    reason: 'pertama',
    idempotencyKey: key,
  })
  assert.equal(first.status, 200)

  const second = await adjust(baseUrl, tokens.admin, {
    partNumber: pn,
    newStore: 140,
    reason: 'kedua beda payload',
    idempotencyKey: key,
  })
  assert.equal(second.status, 409)
  assert.equal(second.body?.code, 'IDEMPOTENCY_CONFLICT')

  const state = await readState(pn)
  assert.equal(state.store, 110)
  assert.equal(state.ledger.length, 1)
})

test('9. error idempotency conflict punya pesan yang jelas', async () => {
  const pn = part('HTTP-MSG')
  await createStock(pn, 100)
  const key = 's2-http-msg-key'

  await adjust(baseUrl, tokens.admin, { partNumber: pn, newStore: 110, reason: 'awal', idempotencyKey: key })
  const response = await adjust(baseUrl, tokens.admin, {
    partNumber: pn,
    newStore: 120,
    reason: 'beda',
    idempotencyKey: key,
  })

  assert.equal(response.status, 409)
  assert.equal(response.body?.code, 'IDEMPOTENCY_CONFLICT')
  assert.equal(typeof response.body?.message, 'string')
  assert.ok(String(response.body?.message).length > 10)
})

test('10. ledger mencatat actor dan audit mencatat alasan', async () => {
  const pn = part('HTTP-AUDIT')
  await createStock(pn, 100)
  const reason = 'stock opname harian'

  const response = await adjust(baseUrl, tokens.admin, { partNumber: pn, newStore: 115, reason })
  assert.equal(response.status, 200)

  const state = await readState(pn)
  assert.equal(state.ledger[0].user, names.admin)
  assert.ok(state.audit[0].detail.includes(reason), `audit detail: ${state.audit[0].detail}`)
  assert.ok(state.audit[0].detail.includes('+15 pcs'), `audit detail: ${state.audit[0].detail}`)
})

test('11. error transaksi tidak meninggalkan saldo dan ledger tidak konsisten', async () => {
  const pn = part('HTTP-CONSISTENT')
  await createStock(pn, 100)

  const attempts = [
    { partNumber: pn, qty: -500, reason: 'gagal negatif' },
    { partNumber: pn, newStore: 100, reason: 'gagal nol' },
  ]
  for (const body of attempts) {
    const response = await adjust(baseUrl, tokens.admin, body)
    assert.ok([400, 422].includes(response.status), JSON.stringify(response.body))
  }

  const state = await readState(pn)
  assert.equal(state.store, 100)
  assert.equal(state.ledger.length, 0)
  assert.equal(state.audit.length, 0)

  const ok = await adjust(baseUrl, tokens.admin, { partNumber: pn, newStore: 90, reason: 'valid setelah gagal' })
  assert.equal(ok.status, 200)
  const after = await readState(pn)
  assert.equal(after.store, 90)
  assert.equal(after.ledger.length, 1)
  assert.equal(after.ledger[0].balance, after.store, 'balance ledger = store')
})

test('12. part tidak ditemukan menghasilkan 404 tanpa tulisan', async () => {
  const pn = part('HTTP-NOT-FOUND')

  const response = await adjust(baseUrl, tokens.admin, { partNumber: pn, newStore: 100, reason: 'tidak ada' })
  assert.equal(response.status, 404)

  const state = await readState(pn)
  assert.equal(state.store, null)
  assert.equal(state.ledger.length, 0)
  assert.equal(state.audit.length, 0)
})
