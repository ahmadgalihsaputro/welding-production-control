import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

test('report pages read real report APIs instead of demo rows', () => {
  const production = read('../src/pages/reports/ProductionReportPage.tsx')
  const ng = read('../src/pages/reports/NgReportPage.tsx')
  const material = read('../src/pages/reports/MaterialUsagePage.tsx')

  assert.ok(production.includes('getProductionReport('))
  assert.ok(ng.includes('getNgReport('))
  assert.ok(material.includes('getMaterialUsage('))
  for (const source of [production, ng, material]) {
    assert.ok(!source.includes("from '../../data/mock'"))
  }
})

test('material usage keeps planned, requested, and consumed separate', () => {
  const material = read('../src/pages/reports/MaterialUsagePage.tsx')
  assert.ok(material.includes('row.plannedPcs'))
  assert.ok(material.includes('row.requestedPcs'))
  assert.ok(material.includes('row.consumedPcs'))
  assert.ok(material.includes('row.returnedPcs'))
  assert.ok(material.includes('row.netPcs'))
})

test('permission matrix comes from the real navigation config', () => {
  const roles = read('../src/pages/users/RolesPermissionsPage.tsx')
  assert.ok(roles.includes("from '../../data/navigation'"))
  assert.ok(!roles.includes("from '../../data/mock'"))
})
