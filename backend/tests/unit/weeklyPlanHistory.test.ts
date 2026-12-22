import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editWeeklyPlanHistoryChanges } from '../../src/modules/weekly-plan/weeklyPlanHistory.js'

const periodStart = new Date('2027-01-04T00:00:00.000Z')
const periodEnd = new Date('2027-01-07T00:00:00.000Z')
const collectDate = new Date('2027-01-04T00:00:00.000Z')

test('history records inactive plan lines as removed while retaining stored rows', () => {
  const changes = editWeeklyPlanHistoryChanges(
    {
      periodStart,
      periodEnd,
      notes: null,
      lines: [{
        partNumber: 'PN-1',
        active: true,
        days: [{ collectDate, customerCollectQty: 10, active: true }],
      }],
    },
    {
      periodStart,
      periodEnd,
      notes: null,
      lines: [{
        partNumber: 'PN-1',
        active: false,
        days: [{ collectDate, customerCollectQty: 10, active: true }],
      }],
    },
  )

  assert.equal(changes.summary.removedParts, 1)
  assert.equal(changes.summary.addedParts, 0)
  assert.deepEqual(changes.fields, [{
    field: 'lines.PN-1.days.2027-01-04.customerCollectQty',
    before: 10,
    after: null,
  }])
})
