import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapQueueItem, toApiType, toUiType } from '../src/lib/productionApi.js'
import { parseKanbanBarcode, scannedKanbanFromPayload } from '../src/lib/kanbanBarcode.js'

test('toApiType and toUiType round-trip every part type', () => {
  const pairs = [
    ['Assy', 'Assy'],
    ['Sub Assy', 'Sub_Assy'],
    ['Press Part', 'Press_Part'],
    ['Child Part', 'Child_Part'],
    ['Bolt', 'Bolt'],
    ['Nut', 'Nut'],
  ] as const
  for (const [ui, api] of pairs) {
    assert.equal(toApiType(ui), api)
    assert.equal(toUiType(api), ui)
  }
})

test('queue API mapping preserves server schedule state', () => {
  const item = mapQueueItem({
    id: 'planned-1',
    no: 1,
    partNumber: '5312C009',
    model: 'MODEL-A',
    type: 'Assy',
    line: 'Robot G',
    process: 'Welding',
    sourceShift: null,
    targetShift: 1,
    kanban: 'K-1',
    taken: 25,
    kanbanQuantity: 25,
    printedQty: 0,
    printedKanbans: 0,
    printStatus: 'pending',
    collectDate: '2026-12-21',
    productionDate: '2026-12-21',
    scheduleState: 'scheduled',
    stock: 0,
    time: '2026-12-20T10:00:00.000Z',
    priority: 'normal',
    status: 'waiting',
  })

  assert.equal(item.scheduleState, 'scheduled')
})

test('barcode parser accepts new part types', () => {
  const parsed = parseKanbanBarcode(JSON.stringify({
    version: 1,
    kanbanId: 'KANBAN-12345',
    partNumber: '5220BA42',
    line: 'Robot G',
    qty: 20,
    operator: 'Operator',
    shift: 1,
    model: 'M1',
    storeLocation: 'STORE',
    kanbanType: 'KD',
    partType: 'Press_Part',
    process: 'PRESS',
    nextProcess: 'WELD',
  }))
  assert.ok(parsed)
  assert.equal(scannedKanbanFromPayload('code', parsed!).type, 'Press Part')
})
