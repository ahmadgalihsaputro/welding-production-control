import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authorizePrint,
  authorizeQueueMutation,
  operatorQueueWhere,
  visibleQueueItems,
  type AreaKey,
} from '../../src/lib/queueAccess.js'

const assyArea: AreaKey = { line: 'Robot G', type: 'Assy', partNumbers: ['5312C009'] }
const assyItem = {
  id: '1',
  line: 'Robot G',
  type: 'Assy' as const,
  partNumber: '5312C009',
  targetShift: 1,
}
const otherLineItem = { ...assyItem, id: '2', line: 'Robot H' }
const subAssyItem = { ...assyItem, id: '3', type: 'Sub_Assy' as const }

test('visible queue items scopes operator_assy to its own area line', () => {
  const visible = visibleQueueItems('operator_assy', [assyItem, otherLineItem, subAssyItem], [assyArea])
  assert.deepEqual(visible.map((item) => item.id), ['1'])
})

test('visible queue items keeps operator_sub_assy inside its area', () => {
  const visible = visibleQueueItems('operator_sub_assy', [assyItem, otherLineItem, subAssyItem], [assyArea])
  assert.deepEqual(visible.map((item) => item.id), [])
})

test('visible queue items keeps operator_both inside its area', () => {
  const visible = visibleQueueItems('operator_both', [assyItem, otherLineItem, subAssyItem], [assyArea])
  assert.deepEqual(visible.map((item) => item.id), ['1'])
})

test('an operator without a valid area configuration sees no queue rows', () => {
  assert.deepEqual(visibleQueueItems('operator_assy', [assyItem, otherLineItem], []), [])
  assert.deepEqual(visibleQueueItems('operator_both', [assyItem], []), [])
})

test('an unknown role fails closed instead of seeing every line', () => {
  assert.deepEqual(visibleQueueItems('supplier', [assyItem, otherLineItem], []), [])
})

test('operator queue filter narrows the database query to its areas', () => {
  const where = operatorQueueWhere('operator_assy', [assyArea]) as {
    AND: Array<{ type?: { in: string[] } } | { OR: Array<Record<string, unknown>> }>
  }
  assert.deepEqual(where.AND[0], { type: { in: ['Assy'] } })
  assert.deepEqual(where.AND[1], {
    OR: [{ line: 'Robot G', type: 'Assy', partNumber: { in: ['5312C009'] } }],
  })
  assert.deepEqual(operatorQueueWhere('operator_assy', []), { id: { in: [] } })
  assert.deepEqual(operatorQueueWhere('admin', [assyArea]), {})
})

test('visible queue items lets admin see all lines', () => {
  const visible = visibleQueueItems('admin', [assyItem, otherLineItem], [])
  assert.equal(visible.length, 2)
})

test('management sees the operational queue read-only', () => {
  const visible = visibleQueueItems('management', [assyItem, otherLineItem, subAssyItem], [])
  assert.equal(visible.length, 3)
  assert.equal(authorizePrint('management', assyItem, [], 1).ok, false)
  assert.equal(authorizeQueueMutation('management', assyItem, [], ['status']).ok, false)
})

test('print authorization allows only the matching shift', () => {
  assert.equal(authorizePrint('operator_assy', assyItem, [assyArea], 1).ok, true)
  assert.equal(authorizePrint('operator_assy', assyItem, [assyArea], 2).ok, false)
  assert.equal(authorizePrint('operator_sub_assy', assyItem, [assyArea], 1).ok, false)
  assert.equal(authorizePrint('admin', assyItem, [], 1).ok, true)
  assert.equal(authorizePrint('admin', otherLineItem, [], 2).ok, true)
  assert.equal(authorizePrint('admin', subAssyItem, [], 1).ok, true)
  assert.equal(authorizePrint('admin', { ...assyItem, targetShift: null }, [], 1).ok, true)
  assert.equal(authorizePrint('admin', assyItem, [], null).ok, true)
})

test('leader loses the cross-shift bypass but keeps the area bypass', () => {
  assert.equal(authorizePrint('leader', assyItem, [], 1).ok, true)
  assert.equal(authorizePrint('leader', { ...assyItem, targetShift: 2 }, [], 2).ok, true)
  assert.equal(authorizePrint('leader', assyItem, [], 2).ok, false)
  assert.equal(authorizePrint('leader', otherLineItem, [], 1).ok, true)
})

test('print authorization denies an unknown shift or a null target shift', () => {
  const noShift = authorizePrint('operator_assy', assyItem, [assyArea], null)
  assert.equal(noShift.ok, false)
  assert.match(noShift.ok ? '' : noShift.message, /belum dapat ditentukan/)

  const noTarget = authorizePrint('operator_assy', { ...assyItem, targetShift: null }, [assyArea], 1)
  assert.equal(noTarget.ok, false)
  assert.match(noTarget.ok ? '' : noTarget.message, /target shift/)
})

test('print authorization rejects operator from another line', () => {
  assert.equal(authorizePrint('operator_assy', otherLineItem, [assyArea], 1).ok, false)
})

test('Robot G planned items unlock only during their Jakarta production date and shift', () => {
  const s1 = {
    ...assyItem,
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const s2 = { ...s1, targetShift: 2 }
  const access = (item: typeof s1, now: string) =>
    authorizePrint('admin', item, [], null, { now: new Date(now), partSkills: [] })

  assert.equal(access(s1, '2026-12-20T12:00:00.000Z').ok, false)
  assert.equal(access(s2, '2026-12-21T02:00:00.000Z').ok, false)
  assert.equal(access(s1, '2026-12-21T02:00:00.000Z').ok, true)
  assert.equal(access(s2, '2026-12-21T13:29:59.000Z').ok, false)
  assert.equal(access(s2, '2026-12-21T13:30:00.000Z').ok, true)
  assert.equal(access(s2, '2026-12-21T18:00:00.000Z').ok, true)
  assert.equal(access(s2, '2026-12-22T00:30:00.000Z').ok, false)
})

test('Robot G planned operator print requires explicit PN skill and matching shift', () => {
  const plannedItem = {
    ...assyItem,
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const fallbackArea = { line: 'Robot G', type: 'Assy', partNumbers: [] }
  const now = new Date('2026-12-21T02:00:00.000Z')
  const partSkills = [{ line: 'Robot G', type: 'Assy', partNumber: '5312C009' }]

  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 1, { now, partSkills: [] }).ok, false)
  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 1, { now, partSkills }).ok, true)
  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 2, { now, partSkills }).ok, false)
  assert.equal(authorizePrint('admin', { ...plannedItem, line: 'Robot H' }, [], null, { now, partSkills }).ok, true)
})

test('future Robot G items stay out of operator queues while legacy items keep visibility', () => {
  const future = {
    ...assyItem,
    id: 'future',
    targetShift: 2,
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const active = {
    ...assyItem,
    id: 'active',
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const legacy = { ...assyItem, id: 'legacy' }
  const context = {
    effectiveShift: 1,
    now: new Date('2026-12-21T02:00:00.000Z'),
    partSkills: [{ line: 'Robot G', type: 'Assy', partNumber: '5312C009' }],
  }

  assert.deepEqual(
    visibleQueueItems('operator_assy', [future, active, legacy], [assyArea], context).map((item) => item.id),
    ['active', 'legacy'],
  )
  assert.deepEqual(
    visibleQueueItems('admin', [future, active, legacy], [], context).map((item) => item.id),
    ['future', 'active', 'legacy'],
  )
})

test('starting or completing Robot G planned items requires the active shift window', () => {
  const plannedItem = {
    ...assyItem,
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const future = {
    nextStatus: 'running',
    effectiveShift: null,
    partSkills: [],
    now: new Date('2026-12-20T12:00:00.000Z'),
  }
  const active = { ...future, nextStatus: 'complete', now: new Date('2026-12-21T02:00:00.000Z') }

  assert.equal(authorizeQueueMutation('admin', plannedItem, [], ['status'], future).ok, false)
  assert.equal(authorizeQueueMutation('admin', plannedItem, [], ['status'], active).ok, true)
  assert.equal(authorizeQueueMutation('leader', plannedItem, [], ['status'], {
    ...active,
    effectiveShift: 2,
  }).ok, false)
  assert.equal(authorizeQueueMutation('admin', plannedItem, [], ['status'], {
    ...future,
    nextStatus: 'waiting',
  }).ok, true)
})

test('queue mutation authorization separates priority from status', () => {
  assert.equal(authorizeQueueMutation('operator_assy', assyItem, [assyArea], ['priority']).ok, true)
  assert.equal(authorizeQueueMutation('operator_assy', assyItem, [assyArea], ['status']).ok, false)
  assert.equal(authorizeQueueMutation('admin', assyItem, [], ['status']).ok, true)
})
