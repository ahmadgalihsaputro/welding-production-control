import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authorizePrint,
  authorizeQueueMutation,
  visibleQueueItems,
  type AreaKey,
} from '../src/lib/queueAccess.js'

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

test('visible queue items lets operator_assy see all Assy items', () => {
  const visible = visibleQueueItems('operator_assy', [assyItem, otherLineItem, subAssyItem], [assyArea])
  assert.deepEqual(visible.map((item) => item.id).sort(), ['1', '2'])
})

test('visible queue items lets operator_sub_assy see all Sub_Assy items', () => {
  const visible = visibleQueueItems('operator_sub_assy', [assyItem, otherLineItem, subAssyItem], [assyArea])
  assert.deepEqual(visible.map((item) => item.id), ['3'])
})

test('visible queue items lets operator_both see all Assy and Sub_Assy items', () => {
  const visible = visibleQueueItems('operator_both', [assyItem, otherLineItem, subAssyItem], [assyArea])
  assert.deepEqual(visible.map((item) => item.id).sort(), ['1', '2', '3'])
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

test('queue mutation authorization separates priority from status', () => {
  assert.equal(authorizeQueueMutation('operator_assy', assyItem, [assyArea], ['priority']).ok, true)
  assert.equal(authorizeQueueMutation('operator_assy', assyItem, [assyArea], ['status']).ok, false)
  assert.equal(authorizeQueueMutation('admin', assyItem, [], ['status']).ok, true)
})
