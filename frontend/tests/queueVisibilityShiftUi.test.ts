import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const queuePage = readFileSync(
  new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
  'utf8',
)
const css = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
const navigation = readFileSync(new URL('../src/data/navigation.ts', import.meta.url), 'utf8')
const topbar = readFileSync(
  new URL('../src/components/layout/Topbar.tsx', import.meta.url),
  'utf8',
)
const appShell = readFileSync(
  new URL('../src/components/layout/AppShell.tsx', import.meta.url),
  'utf8',
)

test('operator queue is not hidden by a mismatched target shift', () => {
  assert.ok(!queuePage.includes('item.targetShift === activeShift'), 'queue must not filter by active target shift')
  assert.ok(queuePage.includes('if (isManagement) return true'), 'management must see the whole operational queue')
})

test('queue cards show scan shift separately from production shift', () => {
  assert.ok(queuePage.includes("t('Scan Shift', 'Scan Shift')"), 'scan shift must be labelled')
  assert.ok(queuePage.includes("t('Produksi Shift', 'Production Shift')"), 'target shift must be labelled separately')
  assert.ok(queuePage.includes('item.sourceShift'), 'grouping must keep sourceShift')
})

test('Admin and Leader see future jobs in a non-printable Terjadwal section', () => {
  assert.ok(queuePage.includes("item.scheduleState === 'scheduled'"), 'future state must leave active queue')
  assert.ok(queuePage.includes('isAdmin || isLeader'), 'only Admin and Leader see scheduled jobs')
  assert.ok(queuePage.includes("t('Terjadwal', 'Scheduled')"), 'scheduled section must be labelled')
  const scheduledStart = queuePage.indexOf('[...scheduledQueue, ...heldScheduleQueue].map')
  const activeStart = queuePage.indexOf('groupedQueue.map', scheduledStart)
  assert.ok(scheduledStart >= 0 && activeStart > scheduledStart, 'scheduled jobs must have a separate view')
  assert.ok(!queuePage.slice(scheduledStart, activeStart).includes('handlePrintGroup'), 'scheduled jobs must not expose print actions')
})

test('queue cards share one flex height and pin the print action bottom', () => {
  const card = css.slice(css.indexOf('.production-queue-card {'), css.indexOf('@container production-queue-card'))
  assert.ok(card.includes('display: flex'), 'card must use flex layout')
  assert.ok(card.includes('flex-direction: column'), 'card content must stack')
  assert.ok(card.includes('height: 100%'), 'cards must fill the grid row equally')
  const actions = css.slice(css.indexOf('.production-queue-card__actions {'), css.indexOf('.production-queue-card__block-reason'))
  assert.ok(actions.includes('margin-top: auto'), 'print actions must stay at the card bottom')
})

test('management can open queue pages read-only', () => {
  assert.match(navigation, /const assyQueueRoles[^\n]*'management'/)
  assert.match(navigation, /const subAssyQueueRoles[^\n]*'management'/)
})

test('scan notices live in the Bell, not in a toast', () => {
  assert.ok(topbar.includes('mergeScanNotification'), 'Bell must merge scan notifications')
  assert.ok(topbar.includes("window.addEventListener('wpc:scan-notification'"), 'Bell must subscribe to scan notices')
  assert.ok(!appShell.includes('wpc:scan-notification'), 'AppShell must not render scan notices as a toast')
})
