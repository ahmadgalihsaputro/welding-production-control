import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeScanRole } from '../../src/shared/scanAccess.js'

test('scan role authorization denies management', () => {
  assert.equal(authorizeScanRole('management', null).ok, false)
})

test('scan role authorization restricts operator assy to assy kanban', () => {
  assert.equal(authorizeScanRole('operator_assy', 'Sub_Assy').ok, false)
  assert.equal(authorizeScanRole('operator_assy', 'Assy').ok, true)
})

test('scan role authorization restricts operator sub assy to sub assy kanban', () => {
  assert.equal(authorizeScanRole('operator_sub_assy', 'Assy').ok, false)
  assert.equal(authorizeScanRole('operator_sub_assy', 'Sub_Assy').ok, true)
})

test('scan role authorization allows dual operator for both production types', () => {
  assert.equal(authorizeScanRole('operator_both', 'Assy').ok, true)
  assert.equal(authorizeScanRole('operator_both', 'Sub_Assy').ok, true)
})

test('scan role authorization allows leader and admin', () => {
  assert.equal(authorizeScanRole('leader', null).ok, true)
  assert.equal(authorizeScanRole('admin', null).ok, true)
})

test('scan role authorization allows new part types for every scan role', () => {
  const roles = ['operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin']
  const partTypes = ['Press_Part', 'Child_Part', 'Bolt', 'Nut'] as const
  for (const role of roles) {
    for (const partType of partTypes) {
      assert.equal(authorizeScanRole(role, partType).ok, true)
    }
  }
  assert.equal(authorizeScanRole('management', 'Bolt').ok, false)
})
