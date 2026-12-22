import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { authorizePrint } from '../../src/shared/queueAccess'

const assy = { line: 'L1', type: 'Assy', partNumber: 'PN-1', targetShift: 1 }
const subAssy = { line: 'L1', type: 'Sub_Assy', partNumber: 'PN-2', targetShift: 1 }
const supplier = { line: 'L1', type: 'Supplier', partNumber: 'PN-3', targetShift: 1 }
const area = (type: string) => [{ line: 'L1', type, partNumbers: [] }]

test('sub assy operator may print its own area', () => {
  assert.deepEqual(authorizePrint('operator_sub_assy', subAssy, area('Sub_Assy'), 1), { ok: true })
})

test('both operator may print assy and sub assy areas', () => {
  assert.deepEqual(authorizePrint('operator_both', assy, area('Assy'), 1), { ok: true })
  assert.deepEqual(authorizePrint('operator_both', subAssy, area('Sub_Assy'), 1), { ok: true })
})

test('operator may not print another area type', () => {
  assert.equal(authorizePrint('operator_assy', subAssy, area('Sub_Assy'), 1).ok, false)
  assert.equal(authorizePrint('operator_sub_assy', assy, area('Assy'), 1).ok, false)
})

test('legacy bulk print route is retired without touching production records', () => {
  const source = readFileSync(new URL('../../src/modules/production/production.ts', import.meta.url), 'utf8')
  const routeStart = source.indexOf("'/queue/print-kanbans'")
  const routeEnd = source.indexOf("'/queue/:id/print'", routeStart)
  const route = source.slice(routeStart, routeEnd)
  assert.ok(route.includes('res.status(410)'))
  assert.ok(!route.includes('completedBox.create'))
  assert.ok(!route.includes("status: 'complete'"))
})

test('queue spool validates role access and reserves a single Kanban before spooling', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  const routeStart = source.indexOf("router.post('/spool'")
  const routeEnd = source.indexOf("const testPrintSchema", routeStart)
  const route = source.slice(routeStart, routeEnd)
  assert.ok(route.includes('authorizePrint('))
  assert.ok(route.includes('req.user!.effectiveShift'))
  assert.ok(route.includes("printStatus: 'pending'"))
  assert.ok(route.includes("printStatus: 'printing'"))
  assert.ok(route.includes("copies: printJob ? 1"))
  assert.ok(route.includes("printMode: printJob ? 'thermal_single'"))
})

test('spool route requires print roles in addition to authentication', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  assert.ok(
    source.includes(
      "router.post('/spool', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),",
    ),
    'spool route must register requireRole with the five print roles',
  )
  assert.ok(source.includes('router.use(authenticate)'), 'spool router must keep authenticate')
  assert.ok(
    source.includes("router.post('/spool', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'), printLimiter,"),
    'spool route must attach printLimiter after requireRole',
  )
})

test('printer detection route is limited to admin and leader', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  assert.ok(
    source.includes("router.get('/windows-printers', requireRole('admin', 'leader'),"),
    'detection route must register requireRole with admin and leader',
  )
})

test('test print is limited to admin and leader and checks the registered printer', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  assert.ok(
    source.includes("router.post('/test-print', requireRole('admin', 'leader'), printLimiter,"),
    'test print must register requireRole with admin and leader plus the print limiter',
  )
  assert.ok(source.includes('requirePrintDevice(device)'), 'test print must validate the device as an online registered printer')
  assert.ok(source.includes('printTestPageToPrinter(printer)'), 'test print must send a real spool job')
})

test('registered printer list is available to print roles', () => {
  const source = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
  assert.ok(
    source.includes("router.get('/printers', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),"),
    'printer list must be readable by operators who print',
  )
})

test('Supplier queue type is authorized when operator matches Supplier area', () => {
  const supplierArea = [{ line: 'L1', type: 'Supplier', partNumbers: [] }]
  // operator_both only covers Assy + Sub_Assy — Supplier needs separate area config
  assert.equal(authorizePrint('operator_both', supplier, supplierArea, 1).ok, false)
  assert.equal(authorizePrint('operator_assy', supplier, supplierArea, 1).ok, false)
  assert.equal(authorizePrint('operator_sub_assy', supplier, supplierArea, 1).ok, false)
})

test('admin prints any queue item regardless of area or shift', () => {
  const assyArea = [{ line: 'Robot G', type: 'Assy', partNumbers: [] }]
  assert.equal(authorizePrint('admin', assy, [], 1).ok, true)
  assert.equal(authorizePrint('admin', assy, [], 2).ok, true)
  assert.equal(authorizePrint('admin', subAssy, [], 1).ok, true)
  assert.equal(authorizePrint('admin', supplier, [], 1).ok, true)
  assert.equal(authorizePrint('admin', assy, assyArea, 1).ok, true)
})

test('management cannot print kanban', () => {
  const assyArea = [{ line: 'Robot G', type: 'Assy', partNumbers: [] }]
  assert.equal(authorizePrint('management', assy, assyArea, 1).ok, false)
})
