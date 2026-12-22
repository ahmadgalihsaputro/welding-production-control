// QA-only mock API for Stage 4 Phase 1 & 2 visual QA. Not app source.
// Usage: node docs/bukti-qa/stage4-phase1-2/mockApi.mjs  (binds 127.0.0.1:4400)
// Fixtures are isolated; no database is touched.
import { createServer } from 'node:http'

const PORT = Number(process.env.MOCK_API_PORT ?? 4400)

const adminUser = {
  id: 'qa-admin',
  employeeId: 'QA-ADMIN',
  username: 'qa.admin',
  name: 'QA Admin',
  email: 'qa.admin@example.test',
  phone: null,
  role: 'admin',
  roleLabel: 'Admin',
  area: 'Produksi',
  line: 'Robot G',
  initials: 'QA',
  status: 'active',
  shiftMode: 'non_shift',
  shiftBase: 1,
  shiftAnchorDate: null,
  currentShift: 1,
  workAreas: [],
}

const leaderUser = {
  ...adminUser,
  id: 'qa-leader',
  employeeId: 'QA-LEADER',
  username: 'qa.leader',
  name: 'QA Leader',
  email: 'qa.leader@example.test',
  role: 'leader',
  roleLabel: 'Leader',
  initials: 'QL',
}

const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']

function dayExtras(persisted = {}) {
  return {
    productionDate: null,
    targetShift: null,
    plannedQtyPcs: null,
    allocationStatus: null,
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
    updatedAt: '2026-12-14T08:00:00.000Z',
    ...persisted,
  }
}

function makePlan({ id, planNumber, status = 'draft', withMissing = true, demandHeavy = true, planExtras = {}, persistedDays = {} }) {
  const line1 = {
    id: 'line-1',
    planId: id,
    partNumber: '5220AU50',
    model: 'QA-MODEL-A',
    line: 'Assy Line 1',
    customerCollectQty: demandHeavy ? 2200 : 500,
    qtyPerKanban: 20,
    qtyPerKanbanSource: 'packaging',
    kanbanRequired: demandHeavy ? 110 : 25,
    remainderPcs: 0,
    cycleTimeSeconds: 60,
    cycleTimeUnit: 'detik/pcs',
    masterDataStatus: 'OK',
    masterDataIssues: null,
    days: dates.map((collectDate, i) => ({
      id: `line-1-day-${i}`,
      lineId: 'line-1',
      collectDate,
      customerCollectQty: demandHeavy ? [100, 100, 1800, 100, 100][i] : 100,
      plannedKanban: demandHeavy ? [5, 5, 90, 5, 5][i] : 5,
      partialPcs: 0,
      cumulativeQty: 0,
      ...dayExtras(persistedDays[`line-1-${collectDate}`]),
    })),
  }
  const line2 = {
    id: 'line-2',
    planId: id,
    partNumber: '5220BA42',
    model: 'QA-MODEL-B',
    line: 'Assy Line 2',
    customerCollectQty: 300,
    qtyPerKanban: 5,
    qtyPerKanbanSource: 'packaging',
    kanbanRequired: 60,
    remainderPcs: 0,
    cycleTimeSeconds: withMissing ? null : 62,
    cycleTimeUnit: 'detik/pcs',
    masterDataStatus: withMissing ? 'MASTER_DATA_MISSING' : 'OK',
    masterDataIssues: withMissing ? ['Cycle time belum diisi'] : null,
    days: dates.map((collectDate, i) => ({
      id: `line-2-day-${i}`,
      lineId: 'line-2',
      collectDate,
      customerCollectQty: 60,
      plannedKanban: 12,
      partialPcs: 0,
      cumulativeQty: 0,
      ...dayExtras(persistedDays[`line-2-${collectDate}`]),
    })),
  }
  return {
    id,
    planNumber,
    revision: 1,
    periodStart: '2026-12-14',
    periodEnd: '2026-12-18',
    productionStart: '2026-12-14',
    productionEnd: '2026-12-18',
    hasOverload: false,
    workingDays: 5,
    status,
    notes: 'QA fixture — bukan data produksi',
    cancelReason: null,
    cancelledAt: null,
    cancelledByName: null,
    createdById: 'qa-admin',
    createdByName: 'QA Admin',
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:00:00.000Z',
    ...planExtras,
    lines: [line1, line2],
  }
}

const savedDaysFixture = {
  'line-1-2026-12-14': {
    productionDate: '2026-12-14',
    targetShift: 1,
    plannedQtyPcs: 100,
    allocationStatus: 'MASTER_DATA_MISSING',
    s1NormalMinutes: 100,
    s1OvertimeMinutes: 0,
    s2NormalMinutes: 0,
    s2OvertimeMinutes: 0,
    overloadMinutes: 0,
    backlogPcs: 0,
    updatedAt: '2026-12-14T09:15:00.000Z',
  },
  'line-1-2026-12-15': {
    productionDate: '2026-12-15',
    targetShift: 1,
    plannedQtyPcs: 100,
    allocationStatus: 'MASTER_DATA_MISSING',
    s1NormalMinutes: 100,
    s1OvertimeMinutes: 0,
    s2NormalMinutes: 0,
    s2OvertimeMinutes: 0,
    overloadMinutes: 0,
    backlogPcs: 0,
    updatedAt: '2026-12-14T09:15:00.000Z',
  },
  'line-1-2026-12-16': {
    productionDate: '2026-12-16',
    targetShift: 2,
    plannedQtyPcs: 1250,
    allocationStatus: 'OVERLOAD',
    s1NormalMinutes: 680,
    s1OvertimeMinutes: 0,
    s2NormalMinutes: 570,
    s2OvertimeMinutes: 0,
    overloadMinutes: 550,
    backlogPcs: 550,
    updatedAt: '2026-12-14T09:15:00.000Z',
  },
}

const plans = {
  'plan-qa-1': makePlan({ id: 'plan-qa-1', planNumber: 'QA-WP-0001' }),
  'plan-saved': makePlan({
    id: 'plan-saved',
    planNumber: 'QA-WP-SAVED',
    planExtras: { hasOverload: true, revision: 2 },
    persistedDays: savedDaysFixture,
  }),
  'plan-error': makePlan({ id: 'plan-error', planNumber: 'QA-WP-ERROR', withMissing: false }),
  'plan-empty': makePlan({ id: 'plan-empty', planNumber: 'QA-WP-EMPTY', withMissing: false }),
  'plan-cancelled': makePlan({
    id: 'plan-cancelled',
    planNumber: 'QA-WP-CANCELLED',
    status: 'cancelled',
    planExtras: {
      cancelReason: 'QA fixture pembatalan.',
      cancelledAt: '2026-12-14T10:00:00.000Z',
      cancelledByName: 'QA Admin',
    },
  }),
}

const responsiveFixtureEnabled = process.env.WPC_QA_RESPONSIVE_FIXTURE === '1'
const responsiveLineNames = Array.from({ length: 33 }, (_, index) => `Assy Line ${index + 1}`)
let qaCandidateNumber = 0
const responsiveParts = Array.from({ length: 330 }, (_, index) => {
  const partNumber = index === 0
    ? '5220AU50'
    : index === 10
      ? '5220BA42'
      : ++qaCandidateNumber <= 53
        ? `QA53-${String(qaCandidateNumber).padStart(3, '0')}`
        : `QA330-${String(index + 1).padStart(3, '0')}`

  return {
    partNumber,
    line: responsiveLineNames[Math.floor(index / 10)],
    type: 'Assy',
    process: 'Welding',
    models: ['QA-MODEL'],
    packaging: 20,
    maxStore: null,
    cycleTime: 60,
    cycleGroupId: null,
    placeholder: false,
    status: 'active',
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:00:00.000Z',
  }
})
const responsiveWorkAreas = responsiveLineNames.map((line, index) => ({
  id: `qa-work-area-${index + 1}`,
  label: `${line} Welding`,
  line,
  type: 'Assy',
  process: 'Welding',
  users: [],
}))

const responsiveLargePlan = makePlan({
  id: 'plan-responsive-large',
  planNumber: 'QA-WP-33L-330PN',
  withMissing: false,
  demandHeavy: false,
})
responsiveLargePlan.lines = responsiveParts.map((part, index) => ({
  ...responsiveLargePlan.lines[0],
  id: `qa-large-line-${index + 1}`,
  planId: responsiveLargePlan.id,
  partNumber: part.partNumber,
  model: part.models[0],
  line: part.line,
  customerCollectQty: 100,
  days: dates.map((collectDate, dayIndex) => ({
    ...responsiveLargePlan.lines[0].days[dayIndex],
    id: `qa-large-line-${index + 1}-${dayIndex + 1}`,
    lineId: `qa-large-line-${index + 1}`,
    collectDate,
  })),
}))
plans['plan-responsive-large'] = responsiveLargePlan

const sixDayPlan = makePlan({
  id: 'plan-qa-six',
  planNumber: 'QA-WP-SIX-DATES',
  withMissing: false,
  demandHeavy: false,
})
sixDayPlan.periodEnd = '2026-12-21'
sixDayPlan.productionEnd = '2026-12-21'
sixDayPlan.workingDays = 6
sixDayPlan.lines = sixDayPlan.lines.map((line) => ({
  ...line,
  days: [...line.days, {
    id: `${line.id}-2026-12-21`,
    lineId: line.id,
    collectDate: '2026-12-21',
    customerCollectQty: 0,
    plannedKanban: 0,
    partialPcs: 0,
    cumulativeQty: 0,
    ...dayExtras(),
  }],
}))
plans['plan-qa-six'] = sixDayPlan
plans['plan-empty-date'] = makePlan({
  id: 'plan-empty-date',
  planNumber: 'QA-WP-EMPTY-DATE',
  withMissing: false,
  demandHeavy: false,
})

const responsivePlans = [
  plans['plan-qa-1'],
  plans['plan-saved'],
  plans['plan-error'],
  plans['plan-cancelled'],
  plans['plan-responsive-large'],
  plans['plan-qa-six'],
  plans['plan-empty-date'],
  ...Array.from({ length: 46 }, (_, index) => makePlan({
    id: `plan-responsive-${index + 1}`,
    planNumber: `QA-WP-RESP-${String(index + 1).padStart(3, '0')}`,
    withMissing: index % 2 === 0,
    demandHeavy: false,
  })),
]

function lineFor(partNumber, dayIdx, planned, s1, s2, backlog, minutes, cycle, missing) {
  return {
    lineId: partNumber === '5220AU50' ? 'line-1' : 'line-2',
    partNumber,
    plannedQtyPcs: planned,
    totalMinutes: minutes,
    cycleTimeSeconds: cycle,
    masterDataStatus: missing ? 'MASTER_DATA_MISSING' : 'OK',
    s1Pcs: s1,
    s2Pcs: s2,
    backlogPcs: backlog,
  }
}

function unit(partNumber, seq, pcs, minutes, isPartial = false) {
  return { partNumber, sequence: seq, pcs, durationMinutes: minutes, isPartial }
}

const heavy = [1800, 0, 0, 0, 0]
const line1Daily = [
  { planned: 100, s1: 100, s2: 0, backlog: 0, minutes: 100 },
  { planned: 100, s1: 100, s2: 0, backlog: 0, minutes: 100 },
  { planned: 1250, s1: 680, s2: 570, backlog: 550, minutes: 1250 },
  { planned: 100, s1: 100, s2: 0, backlog: 0, minutes: 100 },
  { planned: 100, s1: 100, s2: 0, backlog: 0, minutes: 100 },
]

function dailyAllocations() {
  return dates.map((collectDate, i) => {
    const d1 = line1Daily[i]
    const missing = true
    const status = i === 2 ? 'OVERLOAD' : missing ? 'MASTER_DATA_MISSING' : 'OK'
    return {
      collectDate,
      productionDate: collectDate,
      totalMinutes: d1.minutes,
      overloadMinutes: i === 2 ? 550 : 0,
      allocationStatus: status,
      warnings: i === 2 ? ['Demand melebihi kapasitas; sebagian masuk backlog.'] : [],
      masterDataIssues: missing ? ['5220BA42: cycle time belum diisi'] : [],
      targetShift: i === 2 ? 2 : 1,
      normalMinutes: i === 2 ? 680 : d1.minutes,
      overtimeMinutes: i === 2 ? 570 : 0,
      normalSpareMinutes: 0,
      overtimeSpareMinutes: 0,
      totalSpareMinutes: i === 2 ? 0 : 580,
      s1Units: [unit('5220AU50', i * 2 + 1, d1.s1, d1.s1), unit('5220BA42', i * 2 + 9, 60, 0)],
      s2Units: d1.s2 > 0 ? [unit('5220AU50', i * 2 + 2, d1.s2, d1.s2)] : [],
      backlogUnits: d1.backlog > 0 ? [unit('5220AU50', i * 2 + 3, d1.backlog, d1.backlog, true)] : [],
      partShiftAllocations: [
        { partNumber: '5220AU50', shift: 1, totalPcs: d1.s1, totalMinutes: d1.s1, normalMinutes: Math.min(d1.s1, 680), overtimeMinutes: Math.max(0, d1.s1 - 680) },
        { partNumber: '5220AU50', shift: 2, totalPcs: d1.s2, totalMinutes: d1.s2, normalMinutes: Math.min(d1.s2, 570), overtimeMinutes: Math.max(0, d1.s2 - 570) },
        { partNumber: '5220BA42', shift: 1, totalPcs: 60, totalMinutes: 0, normalMinutes: 0, overtimeMinutes: 0 },
        { partNumber: '5220BA42', shift: 2, totalPcs: 0, totalMinutes: 0, normalMinutes: 0, overtimeMinutes: 0 },
      ],
      lines: [
        lineFor('5220AU50', i, d1.planned, d1.s1, d1.s2, d1.backlog, d1.minutes, 60, false),
        lineFor('5220BA42', i, 60, 60, 0, 0, 0, null, missing),
      ],
    }
  })
}

function calculateResponse() {
  const allocs = dailyAllocations()
  return {
    operationalReady: false,
    persistResult: null,
    plan: {
      id: 'plan-qa-1',
      planNumber: 'QA-WP-0001',
      status: 'draft',
      hasOverload: true,
      lines: plans['plan-qa-1'].lines.map((l) => ({
        id: l.id,
        partNumber: l.partNumber,
        model: l.model,
        line: l.line,
        customerCollectQty: l.customerCollectQty,
        cycleTimeSeconds: l.cycleTimeSeconds,
        masterDataStatus: l.masterDataStatus,
        days: l.days.map((d) => ({ id: d.id, collectDate: d.collectDate, customerCollectQty: d.customerCollectQty })),
      })),
    },
    weeklySummary: {
      totalMinutes: 1650,
      totalBacklogMinutes: 550,
      totalBacklogPcs: 550,
      daysWithOverload: 1,
      daysWithMasterDataMissing: 5,
      daysWithForcedOvertime: 0,
    },
    dailyAllocations: allocs,
  }
}

function send(res, status, body, delay = 0) {
  const payload = JSON.stringify(body)
  setTimeout(() => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': '*',
      'Cache-Control': 'no-store',
    })
    res.end(payload)
  }, delay)
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
    })
    req.on('end', () => resolve(raw))
  })
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': '*',
    })
    return res.end()
  }

  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`)
  const path = url.pathname

  if (path === '/api/auth/login' && req.method === 'POST') {
    const body = await readBody(req)
    const isLeader = body.includes('qa.leader')
    return send(res, 200, {
      token: isLeader ? 'qa-leader-token' : 'qa-token',
      user: isLeader ? leaderUser : adminUser,
    })
  }
  if (path === '/api/auth/me') {
    const bearer = String(req.headers.authorization ?? '')
    const user = bearer.includes('qa-leader-token') ? leaderUser : adminUser
    return send(res, 200, { ...user, line: process.env.WPC_QA_TOPBAR_LINE ?? user.line })
  }
  if (path === '/api/auth/preferences') {
    return send(res, 200, { language: 'id', density: 'comfortable', reduceMotion: false, startPage: '/' })
  }
  if (path === '/api/settings/notifications/alerts') {
    return send(res, 200, {
      alerts: [],
      summary: { total: 0, low: 0, high: 0, critical: 0 },
    })
  }
  if (path === '/api/settings/notifications') {
    return send(res, 200, {
      stockAlerts: true,
      lowStock: true,
      criticalStock: true,
      sound: false,
    })
  }
  if (responsiveFixtureEnabled && path === '/api/settings/production-calendar' && req.method === 'GET') {
    return send(res, 200, {
      workdays: [1, 2, 3, 4, 5],
      holidays: [],
      collectiveLeave: [],
      workingOverrides: [],
      source: 'configured',
    })
  }
  if (responsiveFixtureEnabled && path === '/api/master/parts' && req.method === 'GET') {
    const type = url.searchParams.get('type')
    const line = url.searchParams.get('line')
    const status = url.searchParams.get('status')
    const search = (url.searchParams.get('search') ?? '').toLowerCase()
    const items = responsiveParts.filter((part) =>
      (!type || part.type === type)
      && (!line || part.line === line)
      && (!status || part.status === status)
      && (!search || `${part.partNumber} ${part.line} ${part.process}`.toLowerCase().includes(search)))
    return send(res, 200, items)
  }
  if (responsiveFixtureEnabled && path === '/api/master/work-areas' && req.method === 'GET') {
    return send(res, 200, responsiveWorkAreas)
  }
  if (path === '/api/weekly-plan' && req.method === 'GET') {
    if (responsiveFixtureEnabled) {
      const search = (url.searchParams.get('search') ?? '').trim().toLowerCase()
      const status = url.searchParams.get('status')
      const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1)
      const take = Math.max(1, Number.parseInt(url.searchParams.get('take') ?? '20', 10) || 20)
      const filtered = responsivePlans.filter((plan) =>
        (!status || plan.status === status)
        && (!search || `${plan.planNumber} ${plan.notes}`.toLowerCase().includes(search)))
      return send(res, 200, {
        data: filtered.slice((page - 1) * take, page * take),
        page,
        take,
        total: filtered.length,
        totalPages: Math.ceil(filtered.length / take),
      })
    }
    return send(res, 200, {
      data: [plans['plan-qa-1'], plans['plan-saved'], plans['plan-error']],
      page: 1,
      take: 20,
      total: 3,
      totalPages: 1,
    })
  }
  const match = path.match(/^\/api\/weekly-plan\/([^/]+)(\/calculate)?$/)
  if (match) {
    const id = decodeURIComponent(match[1])
    const isCalculate = match[2] !== undefined
    const search = url.searchParams
    const persist = search.get('persist') === '1'
    const persistOverwrite = search.get('persistOverwrite') === '1'

    if (isCalculate) {
      if (id === 'plan-error') {
        return send(res, 500, { message: 'QA simulated calculation failure.' }, 400)
      }
      if (id === 'plan-empty') {
        const response = calculateResponse()
        return send(res, 200, { ...response, dailyAllocations: [] }, 300)
      }
      if (id === 'plan-qa-six') {
        return send(res, 200, { ...calculateResponse(), plan: plans[id] }, 600)
      }
      if (id === 'plan-empty-date') {
        const response = calculateResponse()
        return send(res, 200, {
          ...response,
          plan: plans[id],
          dailyAllocations: response.dailyAllocations.filter((day) => day.collectDate !== '2026-12-15'),
        }, 600)
      }
      if (id === 'plan-saved') {
        if (persist && !persistOverwrite) {
          return send(res, 409, {
            message: 'Allocation already persisted for this plan. Recalculating requires explicit overwrite.',
          })
        }
        if (persist && persistOverwrite) {
          const resp = calculateResponse()
          resp.persistResult = { daysUpdated: 3, hasOverload: true }
          return send(res, 200, resp)
        }
      }
      // Add hasOverload and productionStart/productionEnd for type accuracy
      const planQa1 = plans['plan-qa-1']
      // Keep a visible loading window so the QA drivers can observe the
      // calculating state deterministically.
      return send(res, 200, {
        ...calculateResponse(),
        plan: {
          ...planQa1,
          hasOverload: true,
          productionStart: '2026-12-14',
          productionEnd: '2026-12-18',
        },
      }, 600)
    }
    const plan = plans[id]
    if (!plan) return send(res, 404, { message: 'Weekly production plan not found.' })
    return send(res, 200, plan)
  }

  // Unknown endpoints answer 404 so clients fall back to their error paths.
  return send(res, 404, { message: `QA mock: no fixture for ${req.method} ${path}` })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`QA mock API on http://127.0.0.1:${PORT}/api`)
})
