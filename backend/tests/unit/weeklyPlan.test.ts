import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  collectDatesInPeriod,
  editCollectDates,
  distributeDays,
  distributionTotal,
  isEligibleAssyPart,
  isEligibleWeeklyPlanPart,
  lineMasterDataStatus,
  splitEvenly,
  weeklyPlanCancelSchema,
  weeklyPlanCreateSchema,
  weeklyPlanPatchSchema,
  mapDailyCollectQuantities,
  hasPersistedAllocationData,
  type PlanCalendar,
} from '../../src/modules/weekly-plan/weeklyPlan.js'

const calendar: PlanCalendar = {
  workdays: [1, 2, 3, 4, 5, 6],
  holidays: ['2026-12-14'],
}

describe('Weekly plan — periode dan working days', () => {
  test('notes-only edit retains saved dates after calendar changes; new period uses current calendar', () => {
    const changed: PlanCalendar = { workdays: [2, 3, 4, 5], holidays: [] }
    const saved = ['2026-12-14', '2026-12-15']
    assert.deepEqual(editCollectDates(changed, '2026-12-14', '2026-12-15',
      '2026-12-14', '2026-12-15', saved), saved)
    assert.deepEqual(editCollectDates(changed, '2026-12-14', '2026-12-16',
      '2026-12-14', '2026-12-15', saved), ['2026-12-15', '2026-12-16'])
  })
  test('override menang atas holiday, sementara cuti bersama tetap kandidat', () => {
    const setting = {
      workdays: [1, 2, 3, 4, 5],
      holidays: ['2026-12-14', '2026-12-15'],
      collectiveLeave: ['2026-12-16'],
      workingOverrides: ['2026-12-14'],
    }
    assert.deepEqual(collectDatesInPeriod(setting, '2026-12-14', '2026-12-16'), [
      '2026-12-14', '2026-12-16',
    ])
  })

  test('menolak tanggal yang tidak valid', () => {
    assert.throws(() => collectDatesInPeriod(calendar, '2026-13-01', '2026-12-18'))
    assert.throws(() => collectDatesInPeriod(calendar, '2026-12-01', '2026-12-32'))
    assert.throws(() => collectDatesInPeriod(calendar, '2026-12-1', '2026-12-18'))
  })

  test('menolak periode terbalik', () => {
    assert.throws(() => collectDatesInPeriod(calendar, '2026-12-18', '2026-12-14'))
  })

  test('hanya hari kerja kalender dan bukan hari libur', () => {
    const dates = collectDatesInPeriod(calendar, '2026-12-14', '2026-12-18')
    assert.deepEqual(dates, ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
  })

  test('hari kerja mengikuti kalender: Sabtu kerja, Minggu libur', () => {
    assert.deepEqual(collectDatesInPeriod(calendar, '2026-12-19', '2026-12-20'), ['2026-12-19'])
    assert.deepEqual(
      collectDatesInPeriod({ workdays: [1, 2, 3, 4, 5], holidays: [] }, '2026-12-19', '2026-12-20'),
      [],
    )
  })
})

describe('Weekly plan — distribusi quantity', () => {
  test('weekly totals distribute full Master Data boxes before leftover PCS across workdays', () => {
    const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
    for (const [total, packaging, expected] of [
      [117, 39, [39, 39, 39, 0, 0]],
      [75, 25, [25, 25, 25, 0, 0]],
      [100, 30, [30, 30, 30, 10, 0]],
      [12, 30, [12, 0, 0, 0, 0]],
      [156, 78, [78, 78, 0, 0, 0]],
    ] as const) {
      const days = distributeDays(total, dates, packaging)
      assert.deepEqual(days.map((day) => day.customerCollectQty), expected)
      assert.equal(days.reduce((sum, day) => sum + day.customerCollectQty, 0), total)
      assert.deepEqual(days.map((day) => day.plannedKanban), expected.map((qty) => Math.floor(qty / packaging)))
    }
  })
  test('distribusi rata', () => {
    assert.deepEqual(splitEvenly(1170, 5), [234, 234, 234, 234, 234])
  })

  test('remainder dibagikan ke tanggal paling awal', () => {
    assert.deepEqual(splitEvenly(1171, 5), [235, 234, 234, 234, 234])
    assert.deepEqual(splitEvenly(2, 5), [1, 1, 0, 0, 0])
  })

  test('total hasil distribusi selalu sama dengan demand', () => {
    for (const [total, days] of [
      [1170, 5],
      [1171, 5],
      [1, 5],
      [999, 7],
    ] as const) {
      assert.equal(distributionTotal(splitEvenly(total, days)), total)
    }
  })

  test('menolak input distribusi tidak valid', () => {
    assert.throws(() => splitEvenly(-1, 5))
    assert.throws(() => splitEvenly(10, 0))
    assert.throws(() => splitEvenly(10.5, 5))
  })

  test('daily kanban dan partial diturunkan dari qty per kanban', () => {
    const dates = collectDatesInPeriod(calendar, '2026-12-14', '2026-12-18')
    const days = distributeDays(1171, dates, 39)
    assert.equal(days.length, 4)
    assert.equal(days[0].customerCollectQty, 312)
    assert.equal(days[0].plannedKanban, 8)
    assert.equal(days[0].partialPcs, 0)
    assert.deepEqual(
      days.map((day) => day.cumulativeQty),
      [312, 624, 898, 1171],
    )
    assert.equal(distributionTotal(days.map((day) => day.customerCollectQty)), 1171)
  })
})

describe('Weekly plan — master data', () => {
  test('cycle time kosong menghasilkan MASTER_DATA_MISSING', () => {
    assert.deepEqual(lineMasterDataStatus(null), {
      status: 'MASTER_DATA_MISSING',
      issues: ['CYCLE_TIME_MISSING'],
    })
    assert.deepEqual(lineMasterDataStatus(undefined), {
      status: 'MASTER_DATA_MISSING',
      issues: ['CYCLE_TIME_MISSING'],
    })
    assert.deepEqual(lineMasterDataStatus(0), {
      status: 'MASTER_DATA_MISSING',
      issues: ['CYCLE_TIME_MISSING'],
    })
    assert.deepEqual(lineMasterDataStatus(-2.5), {
      status: 'MASTER_DATA_MISSING',
      issues: ['CYCLE_TIME_MISSING'],
    })
  })

  test('cycle time valid menghasilkan OK', () => {
    assert.deepEqual(lineMasterDataStatus(12.5), { status: 'OK', issues: [] })
  })

  test('hanya Assy Robot G aktif yang boleh dipakai', () => {
    assert.equal(isEligibleAssyPart({ line: 'Robot G', type: 'Assy', status: 'active' }), true)
    assert.equal(isEligibleAssyPart({ line: 'Robot H', type: 'Assy', status: 'active' }), false)
    assert.equal(isEligibleAssyPart({ line: 'Robot G', type: 'Sub_Assy', status: 'active' }), false)
    assert.equal(isEligibleAssyPart({ line: 'Robot G', type: 'Assy', status: 'inactive' }), false)
  })

  test('kandidat baru mensyaratkan Assy aktif non-placeholder, packaging positif, dan WorkArea tepat', () => {
    const part = {
      line: 'Robot H',
      type: 'Assy',
      process: 'Welding',
      status: 'active',
      placeholder: false,
      packaging: 20,
    }
    const areas = [{ line: 'Robot H', type: 'Assy', process: 'Welding' }]
    assert.equal(isEligibleWeeklyPlanPart(part, areas), true)
    assert.equal(isEligibleWeeklyPlanPart({ ...part, type: 'Sub_Assy' }, areas), false)
    assert.equal(isEligibleWeeklyPlanPart({ ...part, status: 'inactive' }, areas), false)
    assert.equal(isEligibleWeeklyPlanPart({ ...part, placeholder: true }, areas), false)
    for (const packaging of [null, 0, -1]) {
      assert.equal(isEligibleWeeklyPlanPart({ ...part, packaging }, areas), false)
    }
    assert.equal(isEligibleWeeklyPlanPart(part, []), false)
    assert.equal(isEligibleWeeklyPlanPart(part, [{ ...areas[0], process: 'Painting' }]), false)
    assert.equal(isEligibleWeeklyPlanPart({ ...part, cycleTime: null }, areas), true)
  })

})

describe('Weekly plan — validasi input', () => {
  const base = {
    periodStart: '2026-12-14',
    periodEnd: '2026-12-18',
    lines: [{ partNumber: '5220BA42', customerCollectQty: 1170 }],
  }

  test('input valid diterima', () => {
    const parsed = weeklyPlanCreateSchema.parse({ ...base, workingDays: 4 })
    assert.equal(parsed.lines.length, 1)
  })

  test('legacy weekly totals remain valid', () => {
    assert.equal(weeklyPlanCreateSchema.safeParse(base).success, true)
  })

  test('PATCH requires a positive client-loaded revision', () => {
    assert.equal(weeklyPlanPatchSchema.safeParse({ ...base, revision: 1 }).success, true)
    assert.equal(weeklyPlanPatchSchema.safeParse(base).success, false)
    assert.equal(weeklyPlanPatchSchema.safeParse({ ...base, revision: 0 }).success, false)
  })

  test('daily input preserves explicit zero alongside positive demand', () => {
    const result = weeklyPlanCreateSchema.safeParse({
      ...base,
      lines: [{
        partNumber: '5220BA42',
        days: [
          { collectDate: '2026-12-15', customerCollectQty: 0 },
          { collectDate: '2026-12-16', customerCollectQty: 10 },
          { collectDate: '2026-12-17', customerCollectQty: 0 },
          { collectDate: '2026-12-18', customerCollectQty: 0 },
        ],
      }],
    })
    assert.equal(result.success, true)
    if (result.success) assert.equal(result.data.lines[0].days?.[0].customerCollectQty, 0)
  })

  test('all-zero daily demand is rejected', () => {
    assert.equal(weeklyPlanCreateSchema.safeParse({
      ...base,
      lines: [{
        partNumber: '5220BA42',
        days: [{ collectDate: '2026-12-15', customerCollectQty: 0 }],
      }],
    }).success, false)
  })

  test('daily dates must be unique and valid', () => {
    for (const days of [
      [
        { collectDate: '2026-12-15', customerCollectQty: 1 },
        { collectDate: '2026-12-15', customerCollectQty: 2 },
      ],
      [{ collectDate: '2026-02-30', customerCollectQty: 1 }],
    ]) {
      assert.equal(weeklyPlanCreateSchema.safeParse({
        ...base,
        lines: [{ partNumber: '5220BA42', days }],
      }).success, false)
    }
  })

  test('daily quantities must be non-negative integers', () => {
    for (const customerCollectQty of [-1, 1.5]) {
      assert.equal(weeklyPlanCreateSchema.safeParse({
        ...base,
        lines: [{
          partNumber: '5220BA42',
          days: [{ collectDate: '2026-12-15', customerCollectQty }],
        }],
      }).success, false)
    }
  })

  test('daily mapping requires every working date and derives day calculations', () => {
    assert.throws(() => mapDailyCollectQuantities(
      [{ collectDate: '2026-12-15', customerCollectQty: 0 }],
      ['2026-12-15', '2026-12-16'],
      10,
    ), /every collect date/)

    assert.deepEqual(mapDailyCollectQuantities(
      [
        { collectDate: '2026-12-15', customerCollectQty: 0 },
        { collectDate: '2026-12-16', customerCollectQty: 12 },
      ],
      ['2026-12-15', '2026-12-16'],
      10,
    ), {
      customerCollectQty: 12,
      distributedDays: [
        { collectDate: '2026-12-15', customerCollectQty: 0, plannedKanban: 0, partialPcs: 0, cumulativeQty: 0 },
        { collectDate: '2026-12-16', customerCollectQty: 12, plannedKanban: 1, partialPcs: 2, cumulativeQty: 12 },
      ],
    })
  })

  test('persisted allocation or release data blocks draft edits', () => {
    assert.equal(hasPersistedAllocationData([
      { allocationStatus: null, releaseKey: null, releasedAt: null },
    ]), false)
    assert.equal(hasPersistedAllocationData([
      { allocationStatus: 'OK', releaseKey: null, releasedAt: null },
    ]), true)
    assert.equal(hasPersistedAllocationData([
      { allocationStatus: null, releaseKey: 'release:day', releasedAt: null },
    ]), true)
    assert.equal(hasPersistedAllocationData([
      { allocationStatus: null, releaseKey: null, releasedAt: new Date() },
    ]), true)
  })

  test('quantity nol, negatif, dan pecahan ditolak', () => {
    for (const qty of [0, -5, 1.5]) {
      assert.equal(
        weeklyPlanCreateSchema.safeParse({
          ...base,
          lines: [{ partNumber: '5220BA42', customerCollectQty: qty }],
        }).success,
        false,
      )
    }
  })

  test('part number duplikat ditolak', () => {
    const result = weeklyPlanCreateSchema.safeParse({
      ...base,
      lines: [
        { partNumber: '5220BA42', customerCollectQty: 10 },
        { partNumber: '5220BA42', customerCollectQty: 20 },
      ],
    })
    assert.equal(result.success, false)
  })

  test('daftar part kosong ditolak', () => {
    assert.equal(weeklyPlanCreateSchema.safeParse({ ...base, lines: [] }).success, false)
  })

  test('tanggal tidak valid dan periode terbalik ditolak', () => {
    assert.equal(weeklyPlanCreateSchema.safeParse({ ...base, periodStart: '2026-02-30' }).success, false)
    assert.equal(
      weeklyPlanCreateSchema.safeParse({
        ...base,
        periodStart: '2026-12-18',
        periodEnd: '2026-12-14',
      }).success,
      false,
    )
  })

  test('working days nol atau pecahan ditolak', () => {
    for (const workingDays of [0, 2.5]) {
      assert.equal(weeklyPlanCreateSchema.safeParse({ ...base, workingDays }).success, false)
    }
  })

  test('reason cancel optional but limited when supplied', () => {
    assert.equal(weeklyPlanCancelSchema.safeParse({}).success, true)
    assert.equal(weeklyPlanCancelSchema.safeParse({ reason: '' }).success, false)
    assert.equal(weeklyPlanCancelSchema.safeParse({ reason: 'ok' }).success, false)
    assert.equal(weeklyPlanCancelSchema.safeParse({ reason: 'short' }).success, false)
    assert.equal(weeklyPlanCancelSchema.safeParse({ reason: 'This is exactly 10' }).success, true)
    assert.equal(weeklyPlanCancelSchema.safeParse({ reason: 'salah input' }).success, true)
  })
})
