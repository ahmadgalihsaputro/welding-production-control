import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { backlogRows, buildWeeklyShiftView, partShiftTotals } from '../src/lib/partShiftView'
import type {
  DailyAllocation,
  KanbanUnitView,
  PartShiftAllocation,
  WeeklyPlanCalculateResponse,
  WeeklyPlanDay,
  WeeklyPlanLine,
} from '../src/types'

const allocation = {
  collectDate: '2026-12-14',
  productionDate: '2026-12-14',
  totalMinutes: 0,
  overloadMinutes: 0,
  allocationStatus: 'OK',
  warnings: [],
  masterDataIssues: [],
  targetShift: null,
  normalMinutes: 0,
  overtimeMinutes: 0,
  normalSpareMinutes: 0,
  overtimeSpareMinutes: 0,
  totalSpareMinutes: 0,
  s1Units: [],
  s2Units: [],
  backlogUnits: [{ partNumber: 'PART-A', sequence: 1, pcs: 78, durationMinutes: 78, isPartial: false }],
  partShiftAllocations: [],
  lines: [
    {
      lineId: 'line-a',
      partNumber: 'PART-A',
      plannedQtyPcs: 0,
      totalMinutes: 0,
      cycleTimeSeconds: 60,
      masterDataStatus: 'OK',
      s1Pcs: 0,
      s2Pcs: 0,
      backlogPcs: 86,
      qtyPerKanban: 78,
      fullKanbanCount: 0,
      partialKanbanCount: 0,
      packagingBacklogPcs: 8,
    },
    {
      lineId: 'line-b',
      partNumber: 'PART-B',
      plannedQtyPcs: 0,
      totalMinutes: 0,
      cycleTimeSeconds: 30,
      masterDataStatus: 'OK',
      s1Pcs: 0,
      s2Pcs: 0,
      backlogPcs: 5,
      qtyPerKanban: 10,
      fullKanbanCount: 0,
      partialKanbanCount: 0,
      packagingBacklogPcs: 5,
    },
  ],
} as DailyAllocation

const planLines = [
  { partNumber: 'PART-A', line: 'Line A' },
  { partNumber: 'PART-B', line: 'Line B' },
] as WeeklyPlanCalculateResponse['plan']['lines']

describe('Weekly Plan backlog view', () => {
  test('renders exact 172-pcs demand as 78 per shift plus 16 packaging-backlog pcs', () => {
    const preview = {
      ...allocation,
      lines: [{
        ...allocation.lines[0],
        plannedQtyPcs: 156,
        s1Pcs: 78,
        s2Pcs: 78,
        backlogPcs: 16,
        packagingBacklogPcs: 16,
      }],
      backlogUnits: [],
    } as DailyAllocation
    const rows = backlogRows(preview, planLines)

    assert.equal(preview.lines[0].plannedQtyPcs, preview.lines[0].s1Pcs + preview.lines[0].s2Pcs)
    assert.equal(preview.lines[0].plannedQtyPcs + rows[0].pcs, 172)
    assert.equal(rows[0].pcs, 16)
    assert.equal(rows[0].unitCount, 0)
    assert.equal(partShiftTotals([preview]).backlogPcs, 16)
  })

  test('includes packaging remainder in pcs while keeping actual backlog kanban count', () => {
    assert.deepEqual(backlogRows(allocation, planLines).map(({ partNumber, pcs, unitCount }) => ({
      partNumber,
      pcs,
      unitCount,
    })), [
      { partNumber: 'PART-A', pcs: 86, unitCount: 1 },
      { partNumber: 'PART-B', pcs: 5, unitCount: 0 },
    ])
    assert.equal(partShiftTotals([allocation]).backlogPcs, 91)
  })

  test('keeps backlog grouped by part and date without losing separate rows', () => {
    const secondDate = {
      ...allocation,
      collectDate: '2026-12-15',
      productionDate: '2026-12-15',
      lines: allocation.lines.map((line) => ({
        ...line,
        backlogPcs: line.partNumber === 'PART-B' ? 7 : 0,
      })),
      backlogUnits: [],
    } as DailyAllocation
    const rows = [allocation, secondDate].flatMap((day) => backlogRows(day, planLines))

    assert.deepEqual(rows.map((row) => [row.collectDate, row.partNumber, row.pcs]), [
      ['2026-12-14', 'PART-A', 86],
      ['2026-12-14', 'PART-B', 5],
      ['2026-12-15', 'PART-B', 7],
    ])
    assert.equal(partShiftTotals([allocation, secondDate]).backlogPcs, 98)
  })
})

function savedDay(
  id: string,
  lineId: string,
  collectDate: string,
  overrides: Partial<WeeklyPlanDay> = {},
): WeeklyPlanDay {
  return {
    id,
    lineId,
    collectDate: `${collectDate}T00:00:00.000Z`,
    customerCollectQty: 0,
    plannedKanban: 0,
    partialPcs: 0,
    cumulativeQty: 0,
    productionDate: null,
    targetShift: null,
    plannedQtyPcs: null,
    allocationStatus: null,
    allocationSnapshot: null,
    s1NormalMinutes: null,
    s1OvertimeMinutes: null,
    s1NormalSpareMinutes: null,
    s1OvertimeSpareMinutes: null,
    s1TotalSpareMinutes: null,
    s2NormalMinutes: null,
    s2OvertimeMinutes: null,
    s2NormalSpareMinutes: null,
    s2OvertimeSpareMinutes: null,
    s2TotalSpareMinutes: null,
    overloadMinutes: null,
    backlogPcs: null,
    releaseKey: null,
    releasedAt: null,
    updatedAt: `${collectDate}T08:00:00.000Z`,
    ...overrides,
  }
}

function weeklyLine(
  partNumber: string,
  lineName: string,
  dates: string[],
  overrides: Partial<WeeklyPlanLine> = {},
): WeeklyPlanLine {
  const id = `line-${partNumber}`
  return {
    id,
    planId: 'plan-1',
    partNumber,
    model: 'MODEL',
    line: lineName,
    customerCollectQty: 0,
    qtyPerKanban: 39,
    qtyPerKanbanSource: 'packaging',
    kanbanRequired: 0,
    remainderPcs: 0,
    cycleTimeSeconds: 60,
    cycleTimeUnit: 'detik/pcs',
    masterDataStatus: 'OK',
    masterDataIssues: null,
    days: dates.map((date, index) => savedDay(`${id}-${index}`, id, date)),
    ...overrides,
  }
}

function dayAllocation(
  date: string,
  entries: Array<{
    partNumber: string
    shift: 1 | 2
    pcs: number
    minutes: number
    units: number[]
  }>,
  warnings: string[] = [],
): DailyAllocation {
  const unitsFor = (shift: 1 | 2): KanbanUnitView[] => entries
    .filter((entry) => entry.shift === shift)
    .flatMap((entry) => entry.units.map((pcs, sequence) => ({
      partNumber: entry.partNumber,
      sequence,
      pcs,
      durationMinutes: entry.minutes / entry.units.length,
      isPartial: pcs < 39,
    })))
  const partShiftAllocations: PartShiftAllocation[] = entries.map((entry) => ({
    partNumber: entry.partNumber,
    shift: entry.shift,
    totalPcs: entry.pcs,
    totalMinutes: entry.minutes,
    normalMinutes: entry.minutes,
    overtimeMinutes: 0,
  }))
  return {
    collectDate: date,
    productionDate: date,
    totalMinutes: entries.reduce((sum, entry) => sum + entry.minutes, 0),
    overloadMinutes: 0,
    allocationStatus: warnings.length > 0 ? 'NO_ACTIVE_SHIFT' : 'OK',
    warnings,
    masterDataIssues: [],
    targetShift: null,
    normalMinutes: 0,
    overtimeMinutes: 0,
    normalSpareMinutes: 0,
    overtimeSpareMinutes: 0,
    totalSpareMinutes: 0,
    s1Units: unitsFor(1),
    s2Units: unitsFor(2),
    backlogUnits: [],
    partShiftAllocations,
    lines: [],
  }
}

function previewResponse(dailyAllocations: DailyAllocation[]): WeeklyPlanCalculateResponse {
  return {
    operationalReady: false,
    readinessBlockers: [],
    persistResult: null,
    plan: {
      id: 'plan-1',
      planNumber: 'WPP-1',
      status: 'draft',
      hasOverload: false,
      lines: [],
    },
    weeklySummary: {
      totalMinutes: 0,
      totalBacklogMinutes: 0,
      totalBacklogPcs: 0,
      daysWithOverload: 0,
      daysWithMasterDataMissing: 0,
      daysWithForcedOvertime: 0,
    },
    dailyAllocations,
  }
}

function snapshot(
  day: WeeklyPlanDay,
  line: WeeklyPlanLine,
  productionDate: string,
  s1Pcs: number,
  s2Pcs: number,
  units: { shift: 1 | 2; sequence: number; pcs: number; isPartial: boolean }[],
) {
  return {
    version: 1,
    planId: line.planId,
    dayId: day.id,
    lineId: line.id,
    partNumber: line.partNumber,
    line: line.line,
    model: line.model,
    process: 'Assy',
    type: 'Assy',
    collectDate: day.collectDate.slice(0, 10),
    productionDate,
    allocationStatus: 'OK',
    qtyPerKanban: 39,
    allowPartialBoxes: false,
    s1Pcs,
    s2Pcs,
    backlogPcs: 0,
    units,
  }
}

test('builds preview rows by production date, shift, and saved line identity', () => {
  const dates = [
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
    '2026-12-19',
  ]
  const lines = [
    weeklyLine('RG-A', 'Robot G', dates),
    weeklyLine('RG-B', 'Robot G', dates),
    weeklyLine('RG-C', 'Robot G', dates),
    weeklyLine('RG-D', 'Robot G', dates),
    weeklyLine('RG-E', 'Robot G', dates),
    weeklyLine('OTHER', 'Line X', dates),
  ]
  const preview = previewResponse([
    dayAllocation('2026-12-14', [
      { partNumber: 'RG-A', shift: 1, pcs: 78, minutes: 60, units: [39, 39] },
      { partNumber: 'RG-A', shift: 2, pcs: 39, minutes: 40, units: [39] },
      { partNumber: 'RG-B', shift: 1, pcs: 39, minutes: 30, units: [39] },
      { partNumber: 'RG-C', shift: 1, pcs: 39, minutes: 15, units: [39] },
      { partNumber: 'OTHER', shift: 2, pcs: 25, minutes: 8, units: [25] },
    ]),
    dayAllocation('2026-12-15', []),
    dayAllocation('2026-12-16', [], ['NON_WORKING_DAY:2026-12-16']),
    dayAllocation('2026-12-17', []),
    dayAllocation('2026-12-18', []),
    dayAllocation('2026-12-19', []),
    dayAllocation('2026-12-21', [
      { partNumber: 'RG-D', shift: 1, pcs: 39, minutes: 20, units: [39] },
    ]),
  ])

  const view = buildWeeklyShiftView(lines, preview)

  assert.equal(view.source, 'preview')
  assert.deepEqual(view.dates, dates)
  assert.deepEqual(view.nonWorkingDates, ['2026-12-16'])
  assert.deepEqual(view.groupsByShift[1]['2026-12-14'].map((group) => [
    group.lineName,
    group.totalMinutes,
    group.rows.map((row) => [row.partNumber, row.pcs, row.unitCount, row.totalMinutes]),
  ]), [[
    'Robot G',
    105,
    [
      ['RG-A', 78, 2, 60],
      ['RG-B', 39, 1, 30],
      ['RG-C', 39, 1, 15],
    ],
  ]])
  assert.deepEqual(view.groupsByShift[2]['2026-12-14'].map((group) => group.lineName), ['Line X', 'Robot G'])
  assert.deepEqual(view.groupsByShift[1]['2026-12-16'], [])
  assert.equal(view.groupsByShift[1]['2026-12-21'], undefined)
})

test('keeps five planned dates when no preview or saved allocation exists', () => {
  const lines = [weeklyLine('RG-A', 'Robot G', [
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
  ])]

  const view = buildWeeklyShiftView(lines, null)

  assert.equal(view.source, 'none')
  assert.deepEqual(view.dates, ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
  assert.deepEqual(view.groupsByShift[1]['2026-12-14'], [])
  assert.deepEqual(view.groupsByShift[2]['2026-12-14'], [])
})

test('released shift dates exclude inactive historical lines and days', () => {
  const activeLine = weeklyLine('RG-A', 'Robot G', [], {
    days: [
      savedDay('active-day', 'line-RG-A', '2026-12-14', { active: true }),
      savedDay('inactive-day', 'line-RG-A', '2026-12-15', { active: false }),
    ],
  })
  const inactiveLine = weeklyLine('RG-B', 'Robot G', ['2026-12-16'], { active: false })

  const view = buildWeeklyShiftView([activeLine, inactiveLine], null)

  assert.deepEqual(view.dates, ['2026-12-14'])
})

test('uses snapshot units once per saved record and never repeats daily minutes per PN', () => {
  const first = savedDay('rg-a-1', 'line-RG-A', '2026-12-14', {
    customerCollectQty: 78,
    productionDate: '2026-12-14T00:00:00.000Z',
    plannedQtyPcs: 78,
    allocationStatus: 'OK',
    s1NormalMinutes: 60,
    s1OvertimeMinutes: 0,
  })
  const second = savedDay('rg-a-2', 'line-RG-A', '2026-12-15', {
    customerCollectQty: 39,
    productionDate: '2026-12-14T00:00:00.000Z',
    plannedQtyPcs: 39,
    allocationStatus: 'OK',
    s1NormalMinutes: 60,
    s1OvertimeMinutes: 0,
  })
  const empty = savedDay('rg-a-3', 'line-RG-A', '2026-12-16')
  const line = weeklyLine('RG-A', 'Stored Robot G', [], {
    days: [
      { ...first, allocationSnapshot: null },
      { ...second, allocationSnapshot: null },
      empty,
    ],
    part: {
      partNumber: 'RG-A',
      line: 'Changed Master Line',
      type: 'Assy',
      packaging: 78,
      cycleTime: 999,
      status: 'active',
    },
  })
  line.days[0].allocationSnapshot = snapshot(first, line, '2026-12-14', 78, 0, [
    { shift: 1, sequence: 0, pcs: 39, isPartial: false },
    { shift: 1, sequence: 1, pcs: 39, isPartial: false },
  ])
  line.days[1].allocationSnapshot = snapshot(second, line, '2026-12-14', 0, 39, [
    { shift: 2, sequence: 2, pcs: 39, isPartial: false },
  ])

  const view = buildWeeklyShiftView([line], null)

  assert.equal(view.source, 'saved')
  assert.deepEqual(view.dates, ['2026-12-14', '2026-12-16'])
  assert.equal(view.groupsByShift[1]['2026-12-14'][0].lineName, 'Stored Robot G')
  assert.deepEqual(view.groupsByShift[1]['2026-12-14'][0].rows.map((row) => [
    row.partNumber, row.pcs, row.unitCount, row.totalMinutes,
  ]), [['RG-A', 78, 2, null]])
  assert.deepEqual(view.groupsByShift[2]['2026-12-14'][0].rows.map((row) => [
    row.partNumber, row.pcs, row.unitCount, row.totalMinutes,
  ]), [['RG-A', 39, 1, null]])
  assert.equal(view.groupsByShift[1]['2026-12-14'][0].totalMinutes, null)
  assert.deepEqual(view.groupsByShift[1]['2026-12-16'], [])
})

test('saved shift view uses historical per-unit seconds instead of current Cycle Time', () => {
  const day = savedDay('rounding-day', 'line-RG-A', '2026-12-14', {
    customerCollectQty: 72,
    productionDate: '2026-12-14T00:00:00.000Z',
    plannedQtyPcs: 78,
    allocationStatus: 'OK',
  })
  const line = weeklyLine('RG-A', 'Stored Robot G', [], {
    cycleTimeSeconds: 999,
    days: [day],
  })
  line.days[0].allocationSnapshot = {
    ...snapshot(day, line, '2026-12-14', 39, 39, [
      { shift: 1, sequence: 0, pcs: 39, isPartial: false },
      { shift: 2, sequence: 1, pcs: 39, isPartial: false },
    ]),
    version: 2,
    roundedTargetPcs: 78,
    roundingPcs: 6,
    units: [
      { shift: 1, sequence: 0, pcs: 39, isPartial: false, durationSeconds: 2340 },
      { shift: 2, sequence: 1, pcs: 39, isPartial: false, durationSeconds: 2340 },
    ],
  }

  const view = buildWeeklyShiftView([line], null)

  assert.equal(view.groupsByShift[1]['2026-12-14'][0].rows[0].totalMinutes, 39)
  assert.equal(view.groupsByShift[1]['2026-12-14'][0].totalMinutes, 39)
  assert.equal(view.groupsByShift[2]['2026-12-14'][0].rows[0].totalMinutes, 39)
  assert.equal(view.groupsByShift[2]['2026-12-14'][0].totalMinutes, 39)
})

test('rejects a saved snapshot whose stored line identity no longer matches', () => {
  const day = savedDay('rg-a-1', 'line-RG-A', '2026-12-14', {
    customerCollectQty: 39,
    productionDate: '2026-12-14T00:00:00.000Z',
    plannedQtyPcs: 39,
    allocationStatus: 'OK',
  })
  const line = weeklyLine('RG-A', 'Stored Robot G', [], { days: [day] })
  line.days[0].allocationSnapshot = {
    ...snapshot(day, line, '2026-12-14', 39, 0, [
      { shift: 1, sequence: 0, pcs: 39, isPartial: false },
    ]),
    line: 'Different Line',
  }

  const view = buildWeeklyShiftView([line], null)

  assert.equal(view.source, 'saved')
  assert.deepEqual(view.groupsByShift[1]['2026-12-14'], [])
})
