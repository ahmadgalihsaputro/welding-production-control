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
  assert.equal(authorizePrint('management', assyItem, []).ok, false)
  assert.equal(authorizeQueueMutation('management', assyItem, [], ['status']).ok, false)
})

test('print authorization allows only assy operator and leader', () => {
  assert.equal(authorizePrint('operator_assy', assyItem, [assyArea]).ok, true)
  assert.equal(authorizePrint('leader', assyItem, []).ok, true)
  assert.equal(authorizePrint('operator_sub_assy', assyItem, [assyArea]).ok, false)
  assert.equal(authorizePrint('admin', assyItem, []).ok, false)
})

test('print authorization rejects operator from another line', () => {
  assert.equal(authorizePrint('operator_assy', otherLineItem, [assyArea]).ok, false)
})

test('queue mutation authorization separates priority from status', () => {
  assert.equal(authorizeQueueMutation('operator_assy', assyItem, [assyArea], ['priority']).ok, true)
  assert.equal(authorizeQueueMutation('operator_assy', assyItem, [assyArea], ['status']).ok, false)
  assert.equal(authorizeQueueMutation('admin', assyItem, [], ['status']).ok, true)
})
