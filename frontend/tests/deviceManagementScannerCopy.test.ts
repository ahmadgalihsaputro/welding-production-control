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

test('all device status copy uses activation language', () => {
  assert.ok(!devicesPage.includes('Hubungkan device?'))
  assert.ok(!devicesPage.includes('Putuskan device?'))
  assert.ok(!devicesPage.includes('Status koneksi akan diperbarui di database.'))
  assert.ok(!devicesPage.includes('dihubungkan'))
  assert.ok(!devicesPage.includes('diputuskan'))
  assert.ok(devicesPage.includes('diaktifkan'))
  assert.ok(devicesPage.includes('dinonaktifkan'))
  assert.ok(!devicesPage.includes('`Terakhir aktif`'))
  assert.ok(devicesPage.includes('Status aktivasi, tipe koneksi, dan penugasan device'))
  assert.ok(!devicesPage.includes('Status, koneksi, dan penugasan device'))
})

test('pairing table cell masks the code with a mask helper', () => {
  assert.ok(devicesPage.includes('maskPairingCode'))
  assert.ok(devicesPage.includes('maskPairingCode(device.pairingCode'))
})

test('admin edit form keeps the full pairing input', () => {
  assert.ok(devicesPage.includes('id="device-pairing"'))
  assert.ok(devicesPage.includes('value={form.pairingCode}'))
  assert.ok(!devicesPage.includes('value={maskPairingCode(form.pairingCode'))
})

test('scanner pairing guidance is rendered only on the scanner view', () => {
  assert.ok(devicesPage.includes("{tab === 'Scanner' && ("))
  assert.ok(devicesPage.includes('Cara pairing scanner'))
  assert.ok(devicesPage.includes('SCN-XXXXXXXX|'))
})

test('printer view has its own guidance and windows spooler copy', () => {
  assert.ok(devicesPage.includes("{tab === 'Printer' && ("))
  assert.ok(devicesPage.includes('Cara kerja printer'))
  assert.ok(devicesPage.includes('antrean printer Windows'))
})

test('printer rows can send a real spooler test print', () => {
  assert.ok(devicesPage.includes('testPrintDevice'))
  assert.ok(devicesPage.includes("device.type === 'Printer' && ("))
  assert.ok(devicesPage.includes('Test print'))
  assert.ok(devicesPage.includes("device.status !== 'online' || !device.windowsPrinterName"))
  assert.ok(devicesPage.includes('spooler Windows'))
})

test('documentation does not claim login-free scanning', () => {
  assert.ok(!devicesPage.includes('tanpa login'))
  assert.ok(!backendReadme.includes('tanpa login'))
  assert.ok(!frontendReadme.includes('tanpa akun login'))
  assert.ok(backendReadme.includes('/api/scan'))
})
