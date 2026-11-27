import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const devicesPage = readFileSync(new URL('../src/pages/users/DevicesPage.tsx', import.meta.url), 'utf8')
const backendReadme = readFileSync(new URL('../../backend/README.md', import.meta.url), 'utf8')
const frontendReadme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')

test('scanner status action is activation, not a connection claim', () => {
  assert.ok(devicesPage.includes("device.type === 'Scanner'"))
  assert.ok(devicesPage.includes('Aktifkan'))
  assert.ok(devicesPage.includes('Nonaktifkan'))
  assert.ok(devicesPage.includes('status administratif'))
  assert.ok(devicesPage.includes('lastSeen'))
})

test('documentation does not claim login-free scanning', () => {
  assert.ok(!devicesPage.includes('tanpa login'))
  assert.ok(!backendReadme.includes('tanpa login'))
  assert.ok(!frontendReadme.includes('tanpa akun login'))
  assert.ok(backendReadme.includes('/api/scan'))
})
