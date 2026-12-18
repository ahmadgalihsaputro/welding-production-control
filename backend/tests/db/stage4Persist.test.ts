// Guard database test. WAJIB di-import paling awal.
import '../helpers/testDbGuard.js'

import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { DailyAllocation } from '../../src/services/productionPlanning.service.js'
import type { ShiftAllocation } from '../../src/lib/kanbanAllocation.js'
import { cleanupWeeklyPlans, createFixtureScope } from '../helpers/fixtureScope.js'
import { planningFixtures } from '../helpers/planningFixtures.js'
const {
  calculatePlanProduction,
  persistProductionAllocation,
  DuplicateAllocationError,
} = await import('../../src/services/productionPlanning.service.js')
const { PrismaClient } = await import('@prisma/client')

const prisma = new PrismaClient()
const scope = createFixtureScope('ST4-PERSIST')
const config = planningFixtures(prisma)

const CYCLE = 60 // seconds per piece
const QTY_PER_KANBAN = 10
const COLLECT_QTY = 1200 // 120 kanban × 10 pcs → 1200 min → overtime phase
const DATES = ['2026-12-14', '2026-12-15']

function shiftAlloc(
  shift: 1 | 2,
  totalMinutes: number,
  normal: number,
  overtime: number
): ShiftAllocation {
  const capacity =
    shift === 1 ? { NORMAL: 480, OVERTIME: 200, MAX: 680 } : { NORMAL: 420, OVERTIME: 150, MAX: 570 }
  return {
    shift,
    units: [],
    totalSeconds: totalMinutes * 60,
    totalMinutes,
    normalMinutes: normal,
    overtimeMinutes: overtime,
    normalSpareMinutes: Math.max(0, capacity.NORMAL - normal),
    overtimeSpareMinutes: Math.max(0, capacity.OVERTIME - overtime),
    totalSpareMinutes: Math.max(0, capacity.MAX - totalMinutes),
  }
}

function mkAlloc(
  collectDate: string,
  lineId: string,
  overrides: Partial<DailyAllocation> = {}
): DailyAllocation {
  return {
    collectDate,
    productionDate: collectDate,
    totalMinutes: 1000,
    overloadMinutes: 0,
    allocationStatus: 'KANBAN_FORCED_OVERTIME',
    warnings: [],
    masterDataIssues: [],
    s1Units: [],
    s2Units: [],
    backlogUnits: [],
    s1Allocation: shiftAlloc(1, 550, 480, 70),
    s2Allocation: shiftAlloc(2, 450, 420, 30),
    partShiftAllocations: [],
    lines: [
      {
        lineId,
        partNumber: '52220ST4',
        plannedQtyPcs: 1000,
        totalMinutes: 1000,
        cycleTimeSeconds: CYCLE,
        masterDataStatus: 'OK',
        s1Pcs: 550,
        s2Pcs: 450,
        backlogPcs: 0,
      },
    ],
    ...overrides,
  }
}

async function createPlanWithPart(opts: {
  planNumber: string
  status?: string
  cycleTime: number | null
  dates: string[]
  collectQty?: number
}): Promise<{ planId: string; lineId: string }> {
  const partNumber = `${scope.prefix}${opts.planNumber}`
  await prisma.stockItem.create({
    data: {
      partNumber,
      category: 'Assy',
      location: 'Store Assy',
      description: 'Stage 4 persist test part',
      store: 100,
      safetyStock: 10,
      maxStore: 500,
      packaging: QTY_PER_KANBAN,
    },
  })
  await prisma.productionPart.create({
    data: {
      partNumber,
      line: 'Robot G',
      type: 'Assy',
      process: 'Welding',
      models: ['MODEL-A'],
      packaging: QTY_PER_KANBAN,
      cycleTime: opts.cycleTime,
      status: 'active',
    },
  })
  const plan = await prisma.weeklyProductionPlan.create({
    data: {
      planNumber: partNumber,
      periodStart: new Date('2026-12-14T00:00:00.000Z'),
      periodEnd: new Date('2026-12-15T00:00:00.000Z'),
      workingDays: opts.dates.length,
      status: opts.status ?? 'draft',
    },
  })
  scope.recordPlan(plan.id)
  const line = await prisma.weeklyProductionPlanLine.create({
    data: {
      planId: plan.id,
      partNumber,
      model: 'MODEL-A',
      line: 'Robot G',
      customerCollectQty: opts.collectQty ?? COLLECT_QTY,
      qtyPerKanban: QTY_PER_KANBAN,
      qtyPerKanbanSource: 'packaging',
      kanbanRequired: (opts.collectQty ?? COLLECT_QTY) / QTY_PER_KANBAN,
      remainderPcs: 0,
      cycleTimeSeconds: opts.cycleTime,
      masterDataStatus: opts.cycleTime === null ? 'MASTER_DATA_MISSING' : 'OK',
    },
  })
  await prisma.weeklyProductionPlanDay.createMany({
    data: opts.dates.map((d) => ({
      lineId: line.id,
      collectDate: new Date(`${d}T00:00:00.000Z`),
      customerCollectQty: opts.collectQty ?? COLLECT_QTY,
      plannedKanban: (opts.collectQty ?? COLLECT_QTY) / QTY_PER_KANBAN,
      partialPcs: 0,
      cumulativeQty: opts.collectQty ?? COLLECT_QTY,
    })),
  })
  return { planId: plan.id, lineId: line.id }
}

describe('Stage 4 persistence — calculate, persist, re-read', () => {
  before(async () => {
    await config.shifts()
    await config.calendar({ workdays: [1, 2, 3, 4, 5], holidays: [] })
  })

  after(async () => {
    try {
      await cleanupWeeklyPlans(prisma, scope)
      const where = { partNumber: { startsWith: scope.prefix } }
      await prisma.productionPart.deleteMany({ where })
      await prisma.stockItem.deleteMany({ where })
    } finally {
      try { await config.restore() } finally { await prisma.$disconnect() }
    }
  })

  test('transaction rollback: failed day update leaves all days untouched', async () => {
    const { planId, lineId } = await createPlanWithPart({
      planNumber: '52220ST4-RB',
      cycleTime: CYCLE,
      dates: DATES,
    })
    // Second allocation references a non-existent line → mid-transaction failure
    const allocations = [
      mkAlloc('2026-12-14', lineId),
      mkAlloc('2026-12-15', 'no-such-line-id'),
    ]
    await assert.rejects(() => persistProductionAllocation(planId, allocations))
    const days = await prisma.weeklyProductionPlanDay.findMany({
      where: { line: { planId } },
      orderBy: { collectDate: 'asc' },
    })
    assert.equal(days.length, 2)
    for (const d of days) {
      assert.equal(d.allocationStatus, null, 'day must be untouched after rollback')
      assert.equal(d.s1NormalMinutes, null)
      assert.equal(d.backlogPcs, 0)
    }
  })

  test('calculate + persist + re-read: mapping, pcs and minutes consistent', async () => {
    const { planId } = await createPlanWithPart({
      planNumber: '52220ST4-CP',
      cycleTime: CYCLE,
      dates: DATES,
    })
    const { dailyAllocations, weeklySummary } = await calculatePlanProduction(planId, 'u')
    assert.equal(dailyAllocations.length, 2)

    const result = await persistProductionAllocation(planId, dailyAllocations)
    assert.equal(result.daysUpdated, 2)

    const planRow = await prisma.weeklyProductionPlan.findUniqueOrThrow({ where: { id: planId } })
    assert.equal(planRow.hasOverload, weeklySummary.daysWithOverload > 0)

    const days = await prisma.weeklyProductionPlanDay.findMany({
      where: { line: { planId } },
      orderBy: { collectDate: 'asc' },
      include: { line: true },
    })
    assert.equal(days.length, 2)

    let totalPcs = 0
    let totalMinutes = 0
    for (const d of days) {
      assert.ok(d.allocationStatus, 'allocationStatus must be set')
      assert.ok(d.productionDate, 'productionDate must be set')
      // PQ-01 Opsi C: planned = S1+S2 teralokasi hari itu, backlog = sisa.
      // per part: planned + backlog = demand harian (row), bukan total mingguan.
      assert.equal(
        d.plannedQtyPcs! + (d.backlogPcs ?? 0),
        d.customerCollectQty,
        `pcs conserved on ${d.collectDate.toISOString()}`
      )
      totalPcs += d.plannedQtyPcs! + (d.backlogPcs ?? 0)
      // per shift minutes: normal + overtime ≤ shift max
      const s1 = (d.s1NormalMinutes ?? 0) + (d.s1OvertimeMinutes ?? 0)
      const s2 = (d.s2NormalMinutes ?? 0) + (d.s2OvertimeMinutes ?? 0)
      assert.ok(s1 <= 680 && s2 <= 570, 'shift minutes within capacity')
      assert.equal(
        (d.s1NormalSpareMinutes ?? 0) + (d.s1OvertimeSpareMinutes ?? 0) + s1,
        680,
        'S1 spare + used = 680'
      )
      assert.equal(
        (d.s2NormalSpareMinutes ?? 0) + (d.s2OvertimeSpareMinutes ?? 0) + s2,
        570,
        'S2 spare + used = 570'
      )
      totalMinutes += s1 + s2 + (d.backlogPcs ?? 0) * CYCLE / 60
    }
    assert.equal(totalPcs, COLLECT_QTY * 2)
    assert.ok(Math.abs(totalMinutes - COLLECT_QTY * 2) < 1, 'minutes conserved across days')
  })

  test('duplicate persist rejected without overwrite, allowed with overwrite', async () => {
    const { planId } = await createPlanWithPart({
      planNumber: '52220ST4-DP',
      cycleTime: CYCLE,
      dates: DATES,
    })
    const { dailyAllocations } = await calculatePlanProduction(planId, 'u')
    await persistProductionAllocation(planId, dailyAllocations)

    await assert.rejects(
      () => persistProductionAllocation(planId, dailyAllocations),
      (err: unknown) => {
        assert.ok(err instanceof DuplicateAllocationError)
        assert.ok((err as DuplicateAllocationError).dayIds.length > 0)
        return true
      }
    )

    const result = await persistProductionAllocation(planId, dailyAllocations, { overwrite: true })
    assert.equal(result.daysUpdated, 2)

    // no duplicate day rows created
    const dayCount = await prisma.weeklyProductionPlanDay.count({ where: { line: { planId } } })
    assert.equal(dayCount, 2)
  })

  test('missing cycleTime: day persisted as MASTER_DATA_MISSING, no invented minutes', async () => {
    const { planId } = await createPlanWithPart({
      planNumber: '52220ST4-MD',
      cycleTime: null,
      dates: ['2026-12-14'],
    })
    const { dailyAllocations, weeklySummary } = await calculatePlanProduction(planId, 'u')
    assert.equal(weeklySummary.daysWithMasterDataMissing, 1)

    await persistProductionAllocation(planId, dailyAllocations)
    const day = await prisma.weeklyProductionPlanDay.findFirstOrThrow({
      where: { line: { planId } },
    })
    assert.equal(day.allocationStatus, 'MASTER_DATA_MISSING')
  })

  test('invalid plan status: calculation rejected for non-draft plan', async () => {
    const { planId } = await createPlanWithPart({
      planNumber: '52220ST4-ST',
      status: 'approved',
      cycleTime: CYCLE,
      dates: ['2026-12-14'],
    })
    await assert.rejects(
      () => calculatePlanProduction(planId, 'u'),
      /Only draft plans can be calculated/
    )
  })
})
