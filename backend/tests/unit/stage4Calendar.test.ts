import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanAllocations } from '../../src/modules/weekly-plan/productionPlanningCore.js'
import {
  DEFAULT_PRODUCTION_CALENDAR,
  isWorkingDate,
  parseProductionCalendar,
} from '../../src/shared/productionCalendar.js'

const workdays = [1, 2, 3, 4, 5]
const monday = '2026-12-14'
const sunday = '2026-12-20'
function calculate(date: string, holidays: string[] = [], workingOverrides: string[] = []) {
  return computePlanAllocations([{
    id: 'line', partNumber: 'TEST', customerCollectQty: 20, qtyPerKanban: 10, cycleTimeSeconds: 60,
    days: [{ id: 'day', lineId: 'line', collectDate: date, customerCollectQty: 20 }],
  }], { workdays, holidays, workingOverrides }).dailyAllocations[0]
}

test('A-06: productionDate == collectDate on working day (no offset)', () => {
  const allocation = calculate('2026-12-16') // Tuesday working day
  assert.equal(allocation.productionDate, '2026-12-16')
  assert.equal(allocation.collectDate, '2026-12-16')
  assert.equal(allocation.allocationStatus, 'OK')
})

test('date-only Jakarta: libur hari Senin dan Minggu tidak menerima produksi', () => {
  for (const date of [monday, sunday]) {
    const allocation = calculate(date, [monday])
    const line = allocation.lines[0]
    assert.equal(allocation.productionDate, date)
    assert.equal(allocation.s1Allocation, null)
    assert.equal(allocation.s2Allocation, null)
    assert.equal(line.plannedQtyPcs, 0)
    assert.equal(line.backlogPcs, 20)
    assert.ok(allocation.warnings.some((warning) => warning.startsWith('NON_WORKING_DAY')))
  }
})

test('working override memulihkan alokasi tanpa menggeser production date', () => {
  const allocation = calculate(sunday, [sunday], [sunday])
  const line = allocation.lines[0]
  assert.equal(allocation.productionDate, sunday)
  assert.equal(line.plannedQtyPcs, 20)
  assert.equal(line.plannedQtyPcs, line.s1Pcs + line.s2Pcs)
  assert.equal(line.plannedQtyPcs + line.backlogPcs, 20)
})

test('kalender parsial dengan fallback workdays tidak dinyatakan configured', () => {
  assert.equal(parseProductionCalendar({ holidays: [] }).source, 'default')
  assert.equal(parseProductionCalendar({ workdays, holidays: ['2026-02-30'] }).source, 'default')
  assert.equal(parseProductionCalendar({ workdays, holidays: [] }).source, 'configured')
})

test('default production calendar is Monday-Friday only', () => {
  assert.deepEqual(DEFAULT_PRODUCTION_CALENDAR.workdays, [1, 2, 3, 4, 5])
  assert.equal(isWorkingDate('2026-12-19', DEFAULT_PRODUCTION_CALENDAR), false)
  assert.equal(isWorkingDate('2026-12-20', DEFAULT_PRODUCTION_CALENDAR), false)
})

test('working override wins over holiday, while collective leave stays a candidate', () => {
  const calendar = parseProductionCalendar({
    workdays,
    holidays: ['2026-12-14'],
    workingOverrides: ['2026-12-14'],
    collectiveLeave: ['2026-12-15'],
  })
  assert.equal(isWorkingDate('2026-12-14', calendar), true)
  assert.equal(isWorkingDate('2026-12-15', calendar), true)
  assert.deepEqual(calendar.collectiveLeave, ['2026-12-15'])
})

test('load leveling excludes Saturday under the default calendar', () => {
  const allocation = computePlanAllocations([{
    id: 'line', partNumber: 'TEST', customerCollectQty: 20, qtyPerKanban: 10, cycleTimeSeconds: 60,
    days: [{ id: 'day', lineId: 'line', collectDate: '2026-12-19', customerCollectQty: 20 }],
  }]).dailyAllocations[0]
  assert.equal(allocation.s1Allocation, null)
  assert.equal(allocation.s2Allocation, null)
  assert.equal(allocation.lines[0].backlogPcs, 20)
})
