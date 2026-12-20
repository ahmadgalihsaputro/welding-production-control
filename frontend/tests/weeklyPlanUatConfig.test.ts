import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isWeeklyPlanUatGateEnabled } from '../src/lib/weeklyPlanUatGate.js'

test('keeps the normal API proxy default and supports an isolated UAT override', async () => {
  const config = await import('../vite.config.js')
  const { getApiProxyTarget } = config
  assert.equal(getApiProxyTarget(''), 'http://127.0.0.1:4000')
  assert.equal(getApiProxyTarget('http://127.0.0.1:4001'), 'http://127.0.0.1:4001')
  assert.equal(config.default.server?.proxy?.['/api']?.target, 'http://127.0.0.1:4000')
  assert.equal(config.default.preview?.proxy?.['/api']?.target, 'http://127.0.0.1:4000')
})

test('enables the Weekly Schedule gate only for explicit UAT opt-in', () => {
  assert.equal(isWeeklyPlanUatGateEnabled('uat', 'true'), true)
  assert.equal(isWeeklyPlanUatGateEnabled('uat', 'false'), false)
  assert.equal(isWeeklyPlanUatGateEnabled('uat', undefined), false)
  assert.equal(isWeeklyPlanUatGateEnabled('uat', 'TRUE'), false)
  assert.equal(isWeeklyPlanUatGateEnabled('uat', '1'), false)
  assert.equal(isWeeklyPlanUatGateEnabled('development', 'true'), false)
  assert.equal(isWeeklyPlanUatGateEnabled('production', 'true'), false)
})
