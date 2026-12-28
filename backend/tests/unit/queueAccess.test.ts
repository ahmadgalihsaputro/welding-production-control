import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  authorizePrint,
  authorizeQueueMutation,
  operatorQueueWhere,
  visibleQueueItems,
  type AreaKey,
} from '../../src/shared/queueAccess.js'

const productionSource = readFileSync(new URL('../../src/modules/production/production.ts', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
const authSource = readFileSync(new URL('../../src/middleware/auth.ts', import.meta.url), 'utf8')
const printingSource = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
const assyArea: AreaKey = { line: 'Robot G', type: 'Assy', partNumbers: ['5312C009'] }
const assyItem = {
  id: '1',
  line: 'Robot G',
  type: 'Assy' as const,
  process: 'Welding',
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
    process: 'Welding',
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const fallbackArea = { line: 'Robot G', type: 'Assy', partNumbers: [] }
  const workAreas = [{ line: 'Robot G', type: 'Assy', process: 'Welding' }]
  const now = new Date('2026-12-21T02:00:00.000Z')
  const partSkills = [{ line: 'Robot G', type: 'Assy', partNumber: '5312C009' }]
  const access = { now, partSkills, workAreas }

  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 1, { ...access, partSkills: [] }).ok, false)
  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 1, access).ok, true)
  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 2, access).ok, false)
  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 1, {
    ...access,
    workAreas: [{ line: 'Robot G', type: 'Assy', process: 'Painting' }],
  }).ok, false)
  assert.equal(authorizePrint('operator_assy', plannedItem, [fallbackArea], 1, {
    ...access,
    workAreas: [],
  }).ok, false)
  assert.equal(authorizePrint('admin', { ...plannedItem, line: 'Robot H' }, [], null, { now, partSkills }).ok, true)
})

test('Robot G planned items stay out of non-Admin queues while Admin can view the schedule', () => {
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
    workAreas: [{ line: 'Robot G', type: 'Assy', process: 'Welding' }],
  }

  assert.deepEqual(
    visibleQueueItems('operator_assy', [future, active, legacy], [assyArea], context).map((item) => item.id),
    ['active', 'legacy'],
  )
  assert.deepEqual(
    visibleQueueItems('admin', [future, active, legacy], [], context).map((item) => item.id),
    ['future', 'active', 'legacy'],
  )
  assert.deepEqual(
    visibleQueueItems('leader', [future, active, legacy], [], context).map((item) => item.id),
    ['active', 'legacy'],
  )
  assert.deepEqual(
    visibleQueueItems('management', [future, active, legacy], [], context).map((item) => item.id),
    ['active', 'legacy'],
  )
  assert.equal(authorizePrint('admin', future, [], null, { now: context.now }).ok, false)
  assert.equal(authorizePrint('leader', future, [], 1, { now: context.now }).ok, false)
})

test('starting or completing Robot G planned items requires the active shift window', () => {
  const plannedItem = {
    ...assyItem,
    process: 'Welding',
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

test('Robot G planned work cannot be reset after starting or completing', () => {
  for (const status of ['running', 'complete']) {
    const result = authorizeQueueMutation(
      'admin',
      { ...assyItem, planStatus: 'planned', status },
      [],
      ['status'],
      { nextStatus: 'waiting' },
    )
    assert.equal(result.ok, false)
    assert.match(result.ok ? '' : result.message, /sudah dimulai|selesai/)
  }

  assert.equal(authorizeQueueMutation(
    'admin',
    { ...assyItem, status: 'running' },
    [],
    ['status'],
    { nextStatus: 'waiting' },
  ).ok, true)
})

test('queue status writes compare the current status to the status authorized', () => {
  const routeStart = productionSource.indexOf("router.patch(\n  '/queue/:id'")
  const routeEnd = productionSource.indexOf("\nconst orderSchema", routeStart)
  const route = productionSource.slice(routeStart, routeEnd)

  assert.match(route, /queueItem\.updateMany\(\{\s*where:\s*\{\s*id:\s*existing\.id,\s*status:\s*existing\.status/s)
  assert.match(route, /Status antrean berubah/)
})

test('queue status compare-and-set refuses items archived after authorization read', () => {
  const routeStart = productionSource.indexOf("router.patch(\n  '/queue/:id'")
  const routeEnd = productionSource.indexOf("\nconst orderSchema", routeStart)
  const route = productionSource.slice(routeStart, routeEnd)

  assert.match(route, /where:\s*\{\s*id:\s*existing\.id,\s*status:\s*existing\.status,\s*archived:\s*false\s*\}/s)
})

test('planned operator visibility requires assigned WorkArea, skill, and account shift', () => {
  const planned = {
    ...assyItem,
    process: 'Welding',
    planStatus: 'planned',
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
  }
  const context = {
    now: new Date('2026-12-21T02:00:00.000Z'),
    effectiveShift: 1 as const,
    partSkills: [{ line: 'Robot G', type: 'Assy', partNumber: '5312C009' }],
    workAreas: [{ line: 'Robot G', type: 'Assy', process: 'Welding' }],
  }

  assert.deepEqual(visibleQueueItems('operator_assy', [planned], [assyArea], context), [planned])
  assert.deepEqual(visibleQueueItems('operator_assy', [planned], [assyArea], {
    ...context,
    workAreas: [{ line: 'Robot G', type: 'Assy', process: 'Painting' }],
  }), [])
  assert.deepEqual(visibleQueueItems('operator_assy', [planned], [assyArea], {
    ...context,
    workAreas: [],
  }), [])
  assert.deepEqual(visibleQueueItems('operator_assy', [planned], [assyArea], {
    ...context,
    partSkills: [],
  }), [])
  assert.deepEqual(visibleQueueItems('operator_assy', [planned], [assyArea], {
    ...context,
    effectiveShift: 2,
  }), [])

  assert.equal(authorizeQueueMutation('operator_assy', planned, [assyArea], ['priority'], context).ok, true)
  assert.equal(authorizeQueueMutation('operator_assy', planned, [assyArea], ['priority'], {
    ...context,
    workAreas: [],
  }).ok, false)
})

test('operator queue ordering passes active schedule access context', () => {
  const routeStart = productionSource.indexOf("router.put(\n  '/queue/order'")
  const routeEnd = productionSource.indexOf('\nconst ', routeStart)
  const route = productionSource.slice(routeStart, routeEnd)

  assert.match(route, /visibleQueueItems\(req\.user!\.role, found, req\.user!\.areas, \{/)
  assert.match(route, /effectiveShift: req\.user!\.effectiveShift/)
  assert.match(route, /partSkills: req\.user!\.partSkills/)
  assert.match(route, /workAreas: req\.user!\.workAreas/)
})

test('authenticated read and print routes pass persisted WorkAreas separately from skills', () => {
  assert.match(authSource, /workAreas:\s*buildWorkAreas\(user\)/)
  assert.match(authSource, /process:\s*workArea\.process/)
  assert.match(productionSource, /partSkills:\s*req\.user!\.partSkills,\s*workAreas:\s*req\.user!\.workAreas/)
  assert.match(printingSource, /partSkills:\s*req\.user!\.partSkills,\s*workAreas:\s*req\.user!\.workAreas/)
})

test('all queues show only current Robot G production date and shift at Jakarta handovers', () => {
  const planned = (id: string, date: string, targetShift: 1 | 2) => ({
    ...assyItem,
    id,
    targetShift,
    process: 'Welding',
    planStatus: 'planned',
    productionDate: new Date(`${date}T00:00:00.000Z`),
  })
  const items = [
    planned('21-s1', '2026-12-21', 1),
    planned('21-s2', '2026-12-21', 2),
    planned('22-s1', '2026-12-22', 1),
    planned('22-s2', '2026-12-22', 2),
    planned('20-s1', '2026-12-20', 1),
  ]
  const skill = [{ line: 'Robot G', type: 'Assy', partNumber: '5312C009' }]
  const visible = (now: string, shift: 1 | 2, partSkills = skill) =>
    visibleQueueItems('operator_assy', items, [assyArea], {
      effectiveShift: shift,
      partSkills,
      workAreas: [{ line: 'Robot G', type: 'Assy', process: 'Welding' }],
      now: new Date(now),
    }).map((item) => item.id)

  assert.deepEqual(visible('2026-12-21T03:00:00.000Z', 1), ['21-s1']) // 10:00 WIB
  assert.deepEqual(visible('2026-12-21T13:29:59.000Z', 1), ['21-s1']) // 20:29:59 WIB
  assert.deepEqual(visible('2026-12-21T13:30:00.000Z', 2), ['21-s2']) // 20:30 WIB
  assert.deepEqual(visible('2026-12-21T18:00:00.000Z', 2), ['21-s2']) // 01:00 WIB next day
  assert.deepEqual(visible('2026-12-22T00:29:59.000Z', 2), ['21-s2']) // 07:29:59 WIB
  assert.deepEqual(visible('2026-12-22T00:30:00.000Z', 1), ['22-s1']) // 07:30 WIB
  assert.deepEqual(visible('2026-12-21T03:00:00.000Z', 2), [])
  assert.deepEqual(visible('2026-12-21T03:00:00.000Z', 1, []), [])
  const allIds = ['21-s1', '21-s2', '22-s1', '22-s2', '20-s1']
  const adminQueue = (now: string) =>
    visibleQueueItems('admin', items, [], { now: new Date(now) }).map((item) => item.id)
  const leaderQueue = (now: string) =>
    visibleQueueItems('leader', items, [], { now: new Date(now) }).map((item) => item.id)

  assert.deepEqual(adminQueue('2026-12-21T03:00:00.000Z'), allIds)
  assert.deepEqual(adminQueue('2026-12-21T13:29:59.000Z'), allIds)
  assert.deepEqual(adminQueue('2026-12-21T13:30:00.000Z'), allIds)
  assert.deepEqual(adminQueue('2026-12-21T18:00:00.000Z'), allIds)
  assert.deepEqual(adminQueue('2026-12-22T00:29:59.000Z'), allIds)
  assert.deepEqual(adminQueue('2026-12-22T00:30:00.000Z'), allIds)
  assert.deepEqual(leaderQueue('2026-12-21T03:00:00.000Z'), ['21-s1'])
  assert.deepEqual(leaderQueue('2026-12-21T13:30:00.000Z'), ['21-s2'])
})
