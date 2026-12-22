import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Prisma } from '@prisma/client'

test('master packaging updates every kanban quantity for the part', async () => {
  const { syncKanbanQuantity } = await import('../../src/modules/master/kanbanQtySync.js')
  let call: { where: Record<string, unknown>; data: Record<string, unknown> } | null = null
  const tx = {
    kanbanPartConfig: {
      updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        call = args
        return { count: 2 }
      },
    },
  } as unknown as Prisma.TransactionClient

  await syncKanbanQuantity(tx, ' 5220ba42 ', 30)

  assert.deepEqual(call?.where, { partNumber: '5220BA42' })
  assert.deepEqual(call?.data, { quantity: 30 })
})

test('both master packaging edits wire the kanban quantity sync', () => {
  const source = readFileSync(new URL('../../src/modules/master/master.ts', import.meta.url), 'utf8')
  const partEdit = source.slice(
    source.indexOf("router.patch('/parts/:partNumber'"),
    source.indexOf("router.delete('/parts/:partNumber'"),
  )
  const policyEdit = source.slice(
    source.indexOf("router.patch('/stock-policy/:partNumber'"),
    source.indexOf("router.delete('/stock-policy/:partNumber'"),
  )
  assert.ok(partEdit.includes('syncKanbanQuantity(tx, partNumber, body.packaging)'))
  assert.ok(policyEdit.includes('syncKanbanQuantity(tx, partNumber, body.packaging)'))
})
