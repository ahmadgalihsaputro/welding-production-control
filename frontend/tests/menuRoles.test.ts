import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/data/navigation.ts', import.meta.url), 'utf8')

test('management can reach the production leaves already allowed to it', () => {
  const roles = source.slice(source.indexOf('const productionRoles'), source.indexOf('const inventoryRoles'))
  assert.ok(roles.includes("'management'"), 'management must see the Production group')
})

test('admin-only allocation stays admin-only until the flow is audited', () => {
  const start = source.indexOf("path: '/production/allocation'")
  const block = source.slice(start, source.indexOf('},', start))
  assert.ok(block.includes("roles: ['admin']"), 'allocation must remain admin-only')
})

test('leader sees operational queues but not user administration', () => {
  const assyQueue = source.slice(source.indexOf('const assyQueueRoles'), source.indexOf('const assyProductionRoles'))
  assert.ok(assyQueue.includes("'leader'"), 'leader must see the Assy queue')
  const users = source.slice(source.indexOf("id: 'users'"), source.indexOf("id: 'settings'"))
  assert.ok(users.includes("roles: ['admin']"), 'leader must not see User Management')
})
