// Guarded browser fixture driver for the isolated Weekly Schedule UAT.
// Run with node --import=tsx from backend/ in before/at phases.
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { planningFixtures } from '../../../backend/tests/helpers/planningFixtures.ts'
import { assertApprovedUatIdentity } from './driverSupport.mjs'
import { validateUatDatabaseTarget } from '../../../backend/src/uat/testDatabaseTarget.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const backend = resolve(root, 'backend')
const output = resolve(here, 'screenshots')
const reportPath = resolve(here, 'evidence.json')
const statePath = '/tmp/opencode/weekly-schedule-uat-20261220-state.json'
const preview = 'http://127.0.0.1:5175'
const cdp = 'http://127.0.0.1:9333'
const partNumber = '75110C000P'
const planNumber = 'WPP-UAT-20261220-75110C000P'
const calendarPlanNumber = 'WPP-UAT-20261220-CALENDAR-75110C000P'
const locationCode = 'WPC-UAT-20261220-STORE'
const printerId = 'WPC-UAT-20261220-PRINTER'
const usernames = ['uat.leader', 'uat.operator', 'uat.noskill']
const employeeIds = ['UATLD01', 'UATOP01', 'UATNS01']
const phase = process.argv[2]

if (!['before', 'at'].includes(phase)) {
  throw new Error('Usage: node --import=tsx docs/bukti-qa/weekly-schedule-uat-20261220/weeklyScheduleUatDriver.mjs before|at')
}

mkdirSync(output, { recursive: true })
mkdirSync(dirname(statePath), { recursive: true })

const target = validateUatDatabaseTarget(process.env)
process.env.DATABASE_URL = target.url
const { PrismaClient } = await import('../../../backend/node_modules/@prisma/client/index.js')
const bcryptModule = await import('../../../backend/node_modules/bcryptjs/index.js')
const bcrypt = bcryptModule.default ?? bcryptModule
const prisma = new PrismaClient()
const results = []
const consoleErrors = []
const failedRequests = []
let ws
let nextId = 1
const pending = new Map()
let report = phase === 'at'
  ? JSON.parse(readFileSync(reportPath, 'utf8'))
  : {
      database: {
        name: target.name,
        host: target.host,
        port: target.port,
        schema: target.schema,
      },
      viewport: '1440x1000',
       fixture: { partNumber, planNumber, calendarPlanNumber, packaging: 25, cycleTimeSeconds: 60 },
      roles: [],
      checks: [],
      screenshots: [],
      consoleErrors: [],
      failedRequests: [],
    }

function check(name, ok, detail = '') {
  const result = { name, ok, ...(detail ? { detail } : {}) }
  results.push(result)
  if (!ok) throw new Error(`${name}${detail ? `: ${detail}` : ''}`)
}

async function verifyDatabaseIdentity() {
  await prisma.$connect()
  const [row] = await prisma.$queryRaw`
    SELECT current_database() AS database,
           current_schema() AS schema,
           host(inet_server_addr()) AS address,
           inet_server_port() AS port
  `
  const identity = {
    database: row.database,
    schema: row.schema,
    address: row.address?.replace(/\/(?:32|128)$/, '') ?? null,
    port: Number(row.port),
  }
  assertApprovedUatIdentity(identity)
  return identity
}

function saveReport(error) {
  report.checks.push(...results)
  report.consoleErrors.push(...consoleErrors)
  report.failedRequests.push(...failedRequests)
  if (error) report.error = error instanceof Error ? error.message : String(error)
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify({
    phase,
    passed: report.checks.filter((item) => item.ok).length,
    failed: report.checks.filter((item) => !item.ok).length,
    error: report.error ?? null,
    report: reportPath,
  }, null, 2))
}

async function openBrowser() {
  const response = await fetch(`${cdp}/json/list`)
  if (!response.ok) throw new Error(`CDP unavailable: HTTP ${response.status}`)
  const pages = await response.json()
  const page = pages.find((item) => item.type === 'page' && item.url === 'about:blank')
    ?? pages.find((item) => item.type === 'page')
  if (!page) throw new Error('No local Chrome page target found.')

  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolvePromise, reject) => {
    ws.addEventListener('open', resolvePromise, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data))
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id)
      pending.delete(message.id)
      clearTimeout(entry.timeout)
      if (message.error) entry.reject(new Error(message.error.message))
      else entry.resolve(message.result)
      return
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '))
    }
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails?.exception?.description ?? 'page exception')
    }
    if (message.method === 'Network.loadingFailed' && message.params.errorText !== 'net::ERR_ABORTED') {
      failedRequests.push(`${message.params.errorText} ${message.params.type}`)
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
}

function send(method, params = {}) {
  const id = nextId++
  return new Promise((resolvePromise, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`CDP timeout: ${method}`))
    }, 20000)
    pending.set(id, { resolve: resolvePromise, reject, timeout })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? 'Browser evaluation failed.')
  }
  return response.result.value
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

async function waitFor(expression, label, timeout = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return
    await sleep(120)
  }
  throw new Error(`Browser wait timed out: ${label}`)
}

async function goto(path) {
  await send('Page.navigate', { url: `${preview}${path}` })
  await waitFor(`document.readyState === 'complete'`, `load ${path}`)
  await sleep(250)
}

async function bodyText() {
  return evaluate('document.body.innerText')
}

async function clickText(text, selector = 'button') {
  const outcome = await evaluate(`(() => {
    const wanted = ${JSON.stringify(text)}
    const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((item) => item.textContent.replace(/\\s+/g, ' ').trim() === wanted)
    if (!element) return { found: false, text: document.body.innerText.slice(-1200) }
    if (element.disabled) {
      return {
        found: true,
        disabled: true,
        title: element.title,
        inputs: [...document.querySelectorAll('input')].map((input) => ({
          id: input.id,
          value: input.value,
          disabled: input.disabled,
        })),
        text: document.body.innerText.slice(-1200),
      }
    }
    element.click()
    return { found: true, disabled: false }
  })()`)
  check(`click ${text}`, outcome.found && outcome.disabled === false, JSON.stringify(outcome))
}

async function setField(selector, value) {
  const changed = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) return false
    element.focus()
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)})
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
    element.blur()
    return true
  })()`)
  check(`set ${selector}`, changed)
}

async function typeAndCommitText(selector, value) {
  const focused = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!(element instanceof HTMLInputElement)) return false
    element.focus()
    element.select()
    return document.activeElement === element
  })()`)
  check(`focus ${selector}`, focused)
  await send('Input.insertText', { text: String(value) })
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
}

async function screenshot(name) {
  const response = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const path = resolve(output, `${name}.png`)
  writeFileSync(path, Buffer.from(response.data, 'base64'))
  report.screenshots.push(path)
}

async function login(username, password) {
  const hasAppOrigin = await evaluate(`location.origin === ${JSON.stringify(new URL(preview).origin)}`)
  if (!hasAppOrigin) await goto('/login')
  await evaluate(`localStorage.clear(); sessionStorage.clear()`)
  await goto('/login')
  await waitFor(`location.pathname === '/login'`, 'login page')
  await waitFor(`!!document.querySelector('#identifier') && !!document.querySelector('#password')`, 'login form')
  await setField('#identifier', username)
  await setField('#password', password)
  await evaluate(`document.querySelector('form.auth-form').requestSubmit()`)
  await waitFor(
    `location.pathname !== '/login' || document.querySelector('#work-area-title')?.textContent === 'Pilih area kerja'`,
    `login ${username}`,
  )
  if (await evaluate(`document.querySelector('#work-area-title')?.textContent === 'Pilih area kerja'`)) {
    const point = await evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"][aria-labelledby="work-area-title"]')
      const button = [...(dialog?.querySelectorAll('button') ?? [])]
        .find((item) => item.textContent.includes('Robot G'))
      if (!button) return null
      const rect = button.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
    check(`find Robot G work area for ${username}`, !!point)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
    await waitFor(`location.pathname !== '/login'`, `finish login ${username}`)
  }
  report.roles.push(username)
}

async function apiRequest(path, method = 'GET', body, token) {
  const headers = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`http://127.0.0.1:4001/api${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, data: await response.json().catch(() => ({})) }
}

async function tokenFromPage() {
  return evaluate(`localStorage.getItem('wpc.api-token.v1')`)
}

async function seedFixture() {
  const conflicts = await Promise.all([
    prisma.user.findMany({
      where: {
        OR: [
          { username: 'admin' },
          { employeeId: 'AD001' },
          { username: { in: usernames } },
          { employeeId: { in: employeeIds } },
        ],
      },
      select: { username: true, employeeId: true },
    }),
    prisma.productionPart.findUnique({ where: { partNumber } }),
    prisma.stockItem.findUnique({ where: { partNumber } }),
    prisma.inventoryLocation.findUnique({ where: { code: locationCode } }),
    prisma.device.findUnique({ where: { id: printerId } }),
    prisma.weeklyProductionPlan.findMany({
      where: { planNumber: { in: [planNumber, calendarPlanNumber] } },
      select: { id: true },
    }),
  ])
  check('fixture namespace is unused', conflicts.every((value) => Array.isArray(value) ? value.length === 0 : value === null))

  const state = {
    adminUserId: null,
    users: [],
    password: randomBytes(24).toString('base64url'),
    workAreaId: null,
    workAreaOwned: false,
    owned: { location: false, stock: false, part: false, printer: false, config: false },
    planIds: [],
    queueItemIds: [],
  }
  try {
    const adminResult = spawnSync(process.execPath, [
      '--import=tsx',
      '--import=./src/uat/bootstrap.ts',
      './src/uat/createAdmin.ts',
    ], {
      cwd: backend,
      env: { ...process.env, UAT_ADMIN_PASSWORD: state.password },
      encoding: 'utf8',
    })
    check('guarded UAT Admin creation', adminResult.status === 0, adminResult.stderr.trim())
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' }, select: { id: true } })
    state.adminUserId = admin.id

    const area = await prisma.workArea.findUnique({
      where: { line_type_process: { line: 'Robot G', type: 'Assy', process: 'Welding' } },
      select: { id: true },
    })
    state.workAreaId = area?.id
    if (!state.workAreaId) {
      const created = await prisma.workArea.create({
        data: { label: 'WPC UAT Robot G', line: 'Robot G', type: 'Assy', process: 'Welding' },
        select: { id: true },
      })
      state.workAreaId = created.id
      state.workAreaOwned = true
    }

    await prisma.inventoryLocation.create({
      data: { code: locationCode, name: 'WPC UAT Store', type: 'Store', line: 'Robot G', status: 'active' },
    })
    state.owned.location = true
    await prisma.stockItem.create({
      data: {
        partNumber,
        description: 'Isolated Weekly Schedule UAT fixture',
        category: 'Assy',
        store: 0,
        buffer: 0,
        safetyStock: 0,
        maxStore: 250,
        packaging: 25,
        location: locationCode,
      },
    })
    state.owned.stock = true
    await prisma.productionPart.create({
      data: {
        partNumber,
        line: 'Robot G',
        type: 'Assy',
        process: 'Welding',
        models: ['MODEL-A'],
        packaging: 25,
        maxStore: 250,
        cycleTime: 60,
        status: 'active',
      },
    })
    state.owned.part = true
    await prisma.device.create({
      data: {
        id: printerId,
        name: 'WPC UAT Printer',
        type: 'Printer',
        location: 'UAT',
        status: 'online',
        connectionType: 'wired',
        windowsPrinterName: 'WPC UAT Printer',
        isDefault: true,
      },
    })
    state.owned.printer = true
    await prisma.kanbanPartConfig.create({
      data: {
        partNumber,
        model: 'MODEL-A',
        quantity: 25,
        storeLocation: locationCode,
        kanbanType: 'Assy',
        nextProcess: 'Assembly',
        printerId,
      },
    })
    state.owned.config = true

    const passwordHash = await bcrypt.hash(state.password, 4)
    for (const user of [
      { username: 'uat.leader', employeeId: 'UATLD01', name: 'UAT Leader', role: 'leader' },
      { username: 'uat.operator', employeeId: 'UATOP01', name: 'UAT Operator', role: 'operator_assy' },
      { username: 'uat.noskill', employeeId: 'UATNS01', name: 'UAT No Skill', role: 'operator_assy' },
    ]) {
      const created = await prisma.user.create({
        data: {
          ...user,
          password: passwordHash,
          roleLabel: user.role,
          area: 'Welding',
          line: 'Robot G',
          status: 'active',
          initials: user.name.split(' ').map((part) => part[0]).join(''),
          shiftMode: user.role === 'operator_assy' ? 'rotating' : 'non_shift',
          shiftBase: 1,
          shiftAnchorDate: user.role === 'operator_assy' ? new Date('2026-12-21T00:00:00.000Z') : null,
        },
        select: { id: true, username: true },
      })
      state.users.push(created)
    }
    const operator = state.users.find((user) => user.username === 'uat.operator')
    const noSkill = state.users.find((user) => user.username === 'uat.noskill')
    await prisma.userWorkArea.createMany({
      data: [operator, noSkill].map((user) => ({ userId: user.id, workAreaId: state.workAreaId })),
    })
    await prisma.userPartSkill.create({ data: { userId: operator.id, partNumber } })
    return state
  } catch (error) {
    await cleanupFixture(state)
    throw error
  }
}

async function cleanupFixture(state) {
  const planRows = state.adminUserId
    ? await prisma.weeklyProductionPlan.findMany({
    where: { planNumber: { in: [planNumber, calendarPlanNumber] }, createdById: state.adminUserId },
        select: { id: true },
      })
    : []
  const planIds = [...new Set([...state.planIds, ...planRows.map((plan) => plan.id)])]
  if (state.owned.part) {
    await prisma.queuePrintJob.deleteMany({ where: { partNumber } })
    await prisma.kanbanScanEvent.deleteMany({ where: { partNumber } })
    await prisma.ledgerEntry.deleteMany({ where: { partNumber } })
    await prisma.collectPlan.deleteMany({ where: { partNumber } })
    await prisma.productionRequest.deleteMany({ where: { partNumber } })
    await prisma.queueItem.deleteMany({ where: { partNumber } })
    await prisma.weeklyPlanReleaseSlot.deleteMany({ where: { partNumber } })
  }
  const { cleanupWeeklyPlans } = await import('../../../backend/tests/helpers/fixtureScope.ts')
  if (planIds.length) await cleanupWeeklyPlans(prisma, { planIds: () => planIds })
  if (state.owned.part) {
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { title: { contains: partNumber } },
          { detail: { contains: partNumber } },
          { line: planNumber },
        ],
      },
    })
  }
  const userIds = state.users.map((user) => user.id)
  await prisma.userPartSkill.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.userWorkArea.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  if (state.adminUserId) {
    const admin = await prisma.user.findUnique({ where: { username: 'admin' }, select: { id: true } })
    if (admin?.id === state.adminUserId) {
      await prisma.user.delete({ where: { id: state.adminUserId } })
    }
  }
  if (state.owned.config) await prisma.kanbanPartConfig.deleteMany({ where: { partNumber } })
  if (state.owned.part) await prisma.productionPart.deleteMany({ where: { partNumber } })
  if (state.owned.stock) await prisma.stockItem.deleteMany({ where: { partNumber } })
  if (state.owned.printer) {
    await prisma.device.deleteMany({ where: { id: printerId } })
  }
  if (state.owned.location) await prisma.inventoryLocation.deleteMany({ where: { code: locationCode } })
  if (state.workAreaOwned && state.workAreaId) {
    await prisma.workArea.deleteMany({ where: { id: state.workAreaId } })
  }
}

async function createAndSchedulePlan(state) {
  await goto('/production/weekly-plan/new')
  await waitFor(`!!document.querySelector('#periodStart')`, 'new weekly plan form')
  await setField('#planNumber', planNumber)
  await setField('#periodEnd', '2026-12-24')
  await setField('#periodStart', '2026-12-21')
  await clickText('Tambah Part')
  await waitFor(`!!document.querySelector('[aria-label="Pilih ${partNumber}"]')`, 'fixture part in picker')
  const selected = await evaluate(`(() => {
    const checkbox = document.querySelector('[aria-label="Pilih ${partNumber}"]')
    if (!checkbox) return false
    checkbox.click()
    return true
  })()`)
  check('select canonical fixture part', selected)
  await clickText('Tambahkan 1 part')
  await waitFor(`!!document.querySelector('[aria-label="Total Order Mingguan ${partNumber}"]')`, 'weekly quantity field')
  const quantitySelector = `[aria-label="Total Order Mingguan ${partNumber}"]`
  await typeAndCommitText(quantitySelector, '250')
  await waitFor(
    `document.querySelector(${JSON.stringify(quantitySelector)})?.closest('tr')?.innerText.includes('75 / 75 / 50 / 50')`,
    'canonical daily quantities',
  )
  await clickText('Buat Rencana')
  await waitFor(`location.pathname.startsWith('/production/weekly-plan/') && !location.pathname.includes('/new')`, 'created plan detail')
  const planId = await evaluate(`location.pathname.split('/').at(-1)`)
  state.planIds.push(planId)
  const created = await prisma.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: { lines: { include: { days: { orderBy: { collectDate: 'asc' } } } } },
  })
  const dailyQuantities = created.lines[0].days.map((day) => day.customerCollectQty)
  check('saved Task 0 daily demand', JSON.stringify(dailyQuantities) === '[75,75,50,50]', JSON.stringify(dailyQuantities))

  await goto(`/production/weekly-plan/edit/${planId}`)
  await waitFor(`!!document.querySelector('#notes')`, 'edit draft form')
  await setField('#notes', 'UAT browser edit')
  await clickText('Simpan Perubahan')
  await waitFor(`location.pathname === ${JSON.stringify(`/production/weekly-plan/${planId}`)}`, 'edited plan detail')
  await clickText('History', '[role="tab"]')
  await waitFor(`document.body.innerText.includes('Rencana diubah')`, 'draft edit history')
  check('Admin sees create and edit History', (await bodyText()).includes('Rencana dibuat'))
  await screenshot('01-admin-history')

  await clickText('Hitung (Preview)')
  await waitFor(`document.body.innerText.includes('Prasyarat produksi terpenuhi')`, 'operational preview')
  const previewText = await bodyText()
  check('preview matches 250 pcs / 10 boxes', previewText.includes('250') && previewText.includes('10'))
  check('preview has no backlog', !previewText.includes('Belum teralokasi'))
  await screenshot('02-admin-preview')

  await clickText('Rilis Produksi', '[role="tab"]')
  await waitFor(`!!document.querySelector('#releaseReason')`, 'schedule confirmation form')
  await setField('#releaseReason', 'UAT fixture release')
  await clickText('Simpan & Jadwalkan ke Antrean Assy')
  await waitFor(
    `document.querySelector('dialog.confirm-dialog')?.open && document.querySelector('#confirm-dialog-title')?.textContent === 'Simpan dan jadwalkan ke Antrean Assy?'`,
    'schedule confirmation dialog',
  )
  await screenshot('03-admin-schedule-confirm')
  await clickText('Simpan & jadwalkan')
  await waitFor(`document.body.innerText.includes('Jadwal diterbitkan ke Antrean Assy.')`, 'schedule completed')

  const items = await prisma.queueItem.findMany({
    where: { partNumber, weeklyPlanReleaseSlot: { planDay: { line: { planId } } } },
    orderBy: [{ productionDate: 'asc' }, { targetShift: 'asc' }, { no: 'asc' }],
  })
  state.queueItemIds = items.map((item) => item.id)
  check('release created ten 25-piece queue items', items.length === 10 && items.every((item) => item.taken === 25))
  const actual = new Map()
  for (const item of items) {
    const key = `${item.productionDate.toISOString().slice(0, 10)}:${item.targetShift}`
    actual.set(key, (actual.get(key) ?? 0) + item.taken)
  }
  const expected = new Map([
    ['2026-12-21:1', 50], ['2026-12-21:2', 25],
    ['2026-12-22:1', 50], ['2026-12-22:2', 25],
    ['2026-12-23:1', 25], ['2026-12-23:2', 25],
    ['2026-12-24:1', 25], ['2026-12-24:2', 25],
  ])
  check('release matches Task 0 date/shift allocation', JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort()))
  check('release left stock and ledger unchanged', (await prisma.stockItem.findUniqueOrThrow({ where: { partNumber } })).store === 0
    && await prisma.ledgerEntry.count({ where: { partNumber } }) === 0)

  const savedDays = await prisma.weeklyProductionPlanDay.findMany({
    where: { line: { planId } },
    select: { allocationSnapshot: true },
  })
  const snapshotPcs = savedDays.reduce((sum, day) => {
    const snapshot = day.allocationSnapshot
    return sum + (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
      ? Number(snapshot.s1Pcs) + Number(snapshot.s2Pcs)
      : 0)
  }, 0)
  check('released plan keeps four version 2 snapshots totaling 250 pcs',
    savedDays.length === 4
    && savedDays.every((day) => day.allocationSnapshot?.version === 2)
    && snapshotPcs === 250)

  await clickText('Data Tersimpan', '[role="tab"]')
  await waitFor(
    `document.body.innerText.includes('Planned tersimpan (pcs)') && document.body.innerText.includes('250')`,
    'released historical allocation snapshot',
  )
  check('Admin sees released allocation in historical data',
    (await bodyText()).includes('Alokasi tersimpan'))
  await screenshot('04-admin-saved-snapshot')
  await screenshot('03-admin-scheduled')
  return { planId, firstShiftItemId: items.find((item) => item.productionDate.toISOString().startsWith('2026-12-21') && item.targetShift === 1)?.id }
}

async function checkCalendarBacklogScenario(state) {
  const fixture = planningFixtures(prisma)
  try {
    await fixture.calendar({
      workdays: [1, 2, 3, 4, 5],
      holidays: ['2026-12-22', '2026-12-23'],
      workingOverrides: ['2026-12-22'],
    })
    await goto('/production/weekly-plan/new')
    await waitFor(`!!document.querySelector('#periodStart')`, 'calendar scenario form')
    await waitFor(
      `!document.body.innerText.includes('Kalender memakai default Senin–Jumat')`,
      'configured production calendar loaded',
    )
    await setField('#planNumber', calendarPlanNumber)
    await setField('#periodEnd', '2026-12-24')
    await setField('#periodStart', '2026-12-21')
    await waitFor(
      `(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === 'Tambah Part' && !button.disabled))()`,
      'fixture part availability',
    )
    await clickText('Tambah Part')
    await waitFor(`!!document.querySelector('[aria-label="Pilih ${partNumber}"]')`, 'calendar scenario fixture part')
    const partSelected = await evaluate(`(() => {
      const checkbox = document.querySelector('[aria-label="Pilih ${partNumber}"]')
      if (!checkbox) return false
      checkbox.click()
      return true
    })()`)
    check('select calendar scenario fixture part', partSelected)
    await clickText('Tambahkan 1 part')
    const quantitySelector = `[aria-label="Total Order Mingguan ${partNumber}"]`
    await waitFor(`!!document.querySelector(${JSON.stringify(quantitySelector)})`, 'calendar scenario quantity')
    await typeAndCommitText(quantitySelector, '15000')
    const formText = await bodyText()
    check('calendar UI includes working override and skips holiday',
      formText.includes('3 hari kerja')
      && formText.includes('21 Des:')
      && formText.includes('22 Des:')
      && formText.includes('24 Des:')
      && !formText.includes('23 Des:'),
      formText.slice(-1200))
    await clickText('Buat Rencana')
    await waitFor(
      `location.pathname.startsWith('/production/weekly-plan/') && !location.pathname.includes('/new')`,
      'calendar scenario draft',
    )
    const planId = await evaluate(`location.pathname.split('/').at(-1)`)
    state.planIds.push(planId)
    await waitFor(
      `([...document.querySelectorAll('button')].some((button) => button.textContent.replace(/\\s+/g, ' ').trim() === 'Hitung (Preview)'))`,
      'calendar scenario preview action',
    )
    await clickText('Hitung (Preview)')
    try {
      await waitFor(
        `document.body.innerText.includes('Backlog (pcs)') && document.body.innerText.includes('Backlog total')`,
        'calendar scenario backlog preview',
      )
    } catch (error) {
      throw new Error(`${error.message}: ${(await bodyText()).slice(-1200)}`)
    }
    const previewText = await bodyText()
    check('separate high-demand browser scenario exposes backlog',
      previewText.includes('Backlog (pcs)') && previewText.includes('Backlog total'),
      previewText.slice(-1200))
    await screenshot('07-admin-calendar-backlog-preview')
  } finally {
    await fixture.restore()
  }
}

async function checkBeforeShift(state, itemId) {
  const operatorToken = await tokenFromPage()
  check('operator session token available', typeof operatorToken === 'string' && operatorToken.length > 20)
  const expectedOperator = state.users.find((user) => user.username === 'uat.operator')
  const identityResponse = await fetch('http://127.0.0.1:4001/api/auth/me', {
    headers: { Authorization: `Bearer ${operatorToken}` },
  })
  const identity = await identityResponse.json().catch(() => ({}))
  check('operator token resolves to active fixture user',
    identityResponse.status === 200 && identity.id === expectedOperator?.id && identity.role === 'operator_assy',
    JSON.stringify({ status: identityResponse.status, id: identity.id, role: identity.role }))
  const label = await apiRequest(`/production/queue/${itemId}/label`, 'GET', undefined, operatorToken)
  const spool = await apiRequest('/printing/spool', 'POST', {
    printerId,
    pngBase64: Buffer.from('x'.repeat(120)).toString('base64'),
    queueItemId: itemId,
    requestId: randomUUID(),
    queueItemQuantity: 25,
  }, operatorToken)
  const mutation = await apiRequest(`/production/queue/${itemId}`, 'PATCH', { status: 'running' }, operatorToken)
  check('pre-shift label, spool, and status mutation are denied', label.status === 403 && spool.status === 403 && mutation.status === 403,
    JSON.stringify({ label: label.status, spool: spool.status, mutation: mutation.status }))
  check('pre-shift denial wrote no print job', await prisma.queuePrintJob.count({ where: { queueItemId: itemId } }) === 0)
  check('pre-shift denial left queue waiting', (await prisma.queueItem.findUniqueOrThrow({ where: { id: itemId } })).status === 'waiting')

  await login('uat.leader', state.password)
  await clickText('Production Control')
  await waitFor(`!!document.querySelector('a[href="/production/assy-queue"]')`, 'Leader Assy queue navigation')
  const queueLinkClicked = await evaluate(`(() => {
    const link = document.querySelector('a[href="/production/assy-queue"]')
    if (!link) return false
    link.click()
    return true
  })()`)
  check('open Leader Assy queue', queueLinkClicked)
  await waitFor(`document.body.innerText.includes('Terjadwal') && document.body.innerText.includes('${partNumber}')`, 'Leader scheduled queue')
  await screenshot('04-leader-scheduled')
  check('Leader sees future Robot G items as scheduled', (await bodyText()).includes('Terjadwal'))
}

async function runBeforeShift() {
  let state
  let error
  try {
    const identity = await verifyDatabaseIdentity()
    report.database.identity = identity
    check('backend fixed clock is before Shift 1', process.env.WPC_UAT_NOW === '2026-12-21T00:29:59.000Z')
    state = await seedFixture()
    await openBrowser()
    await login('admin', state.password)
    await screenshot('00-admin-login')
    await checkCalendarBacklogScenario(state)
    const { planId, firstShiftItemId } = await createAndSchedulePlan(state)
    check('first Shift 1 queue item exists', !!firstShiftItemId)
    await goto('/production/assy-queue')
    await waitFor(`document.body.innerText.includes('Terjadwal') && document.body.innerText.includes('${partNumber}')`, 'Admin scheduled queue')
    await screenshot('03-admin-scheduled')

    await login('uat.operator', state.password)
    await checkBeforeShift(state, firstShiftItemId)
    state.planId = planId
    writeFileSync(statePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
    report.clockBeforeShift = process.env.WPC_UAT_NOW
    check('UAT fixture state saved for at-shift phase', true)
  } catch (caught) {
    error = caught
    if (state) {
      try {
        await verifyDatabaseIdentity()
        await cleanupFixture(state)
      } catch (cleanupError) {
        results.push({ name: 'fixture cleanup after failed before-shift phase', ok: false, detail: String(cleanupError) })
      }
    }
    try { unlinkSync(statePath) } catch {}
  } finally {
    if (ws) ws.close()
    await prisma.$disconnect()
    saveReport(error)
  }
  if (error) throw error
}

async function runAtShift() {
  const state = JSON.parse(readFileSync(statePath, 'utf8'))
  let error
  try {
    const identity = await verifyDatabaseIdentity()
    report.database.identity = identity
    check('backend fixed clock is at Shift 1 start', process.env.WPC_UAT_NOW === '2026-12-21T00:30:00.000Z')
    const item = await prisma.queueItem.findFirstOrThrow({
      where: { id: { in: state.queueItemIds }, targetShift: 1 },
      orderBy: [{ productionDate: 'asc' }, { no: 'asc' }],
    })
    check('active fixture queue item is still waiting', item.status === 'waiting' && item.printStatus === 'pending')

    await openBrowser()
    await login('uat.noskill', state.password)
    await waitFor(`document.readyState === 'complete'`, 'no-skill queue')
    check('operator without PN skill cannot see fixture queue', !(await bodyText()).includes(partNumber))
    await screenshot('05-noskill-queue')

    await login('uat.operator', state.password)
    await waitFor(`document.body.innerText.includes('${partNumber}')`, 'qualified operator queue')
    const clicked = await evaluate(`(() => {
      const card = [...document.querySelectorAll('article.production-queue-card')]
        .find((element) => element.querySelector('h3')?.textContent.trim() === '${partNumber}')
      const button = card && [...card.querySelectorAll('button')]
        .find((element) => element.textContent.trim() === 'Cetak')
      if (!button || button.disabled) return false
      button.click()
      return true
    })()`)
    check('qualified operator can print one fixture Kanban', clicked)
    await waitFor(`document.body.innerText.includes('berhasil dikirim ke Windows Spooler')`, 'accepted printer stub result', 20000)
    await screenshot('06-operator-print')

    const idempotencyKey = randomUUID()
    const scanResults = await evaluate(`(async () => {
      const token = localStorage.getItem('wpc.api-token.v1')
      const body = ${JSON.stringify({ code: partNumber, source: 'hid', idempotencyKey })}
      const send = async () => {
        const response = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(body),
        })
        return { status: response.status, data: await response.json().catch(() => ({})) }
      }
      return [await send(), await send()]
    })()`)
    check('browser scan and same-key replay share one scan ID',
      scanResults[0].status === 201 && scanResults[1].status === 201
      && scanResults[0].data.request.id === scanResults[1].data.request.id,
      JSON.stringify(scanResults.map((result) => ({ status: result.status, id: result.data.request?.id })))
    )

    const printJobs = await prisma.queuePrintJob.findMany({ where: { queueItemId: item.id } })
    const scans = await prisma.kanbanScanEvent.findMany({ where: { partNumber } })
    const ledger = await prisma.ledgerEntry.findMany({ where: { partNumber }, orderBy: { createdAt: 'asc' } })
    const stock = await prisma.stockItem.findUniqueOrThrow({ where: { partNumber } })
    check('one print job and one scan event persisted', printJobs.length === 1 && scans.length === 1)
    check('ledger has distinct +25 Store In and −25 pickup references',
      ledger.length === 2
      && ledger.some((entry) => entry.type === 'Store In' && entry.qty === 25 && entry.reference.startsWith('PRINT:'))
      && ledger.some((entry) => entry.type === 'Collect Pickup' && entry.qty === -25 && entry.reference === `SCAN:${scans[0]?.kanbanId}`)
      && ledger[0].reference !== ledger[1].reference)
    check('release changed no stock; print and pickup net to zero', stock.store === 0)
    check('scan replay wrote only one event and two total ledger entries',
      scans.length === 1 && await prisma.ledgerEntry.count({ where: { partNumber } }) === 2)

    report.clockAtShift = process.env.WPC_UAT_NOW
    report.reconciliation = {
      scheduledQueueItems: state.queueItemIds.length,
      printedItemId: item.id,
      printJobId: printJobs[0]?.id,
      scanEventId: scans[0]?.id,
      ledger: ledger.map((entry) => ({ type: entry.type, qty: entry.qty, reference: entry.reference })),
      endingStore: stock.store,
    }
    report.roles.push('Admin', 'Leader', 'Operator without skill', 'Qualified operator')
  } catch (caught) {
    error = caught
  } finally {
    if (state) {
      try {
        await verifyDatabaseIdentity()
        await cleanupFixture(state)
      } catch (cleanupError) {
        results.push({ name: 'isolated fixture cleanup', ok: false, detail: String(cleanupError) })
        error ??= cleanupError
      }
    }
    try { unlinkSync(statePath) } catch {}
    if (ws) ws.close()
    await prisma.$disconnect()
    saveReport(error)
  }
  if (error) throw error
}

if (phase === 'before') await runBeforeShift()
else await runAtShift()
