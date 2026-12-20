import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const cards = readFileSync(new URL('../src/pages/production/WeeklyPlanShiftCards.tsx', import.meta.url), 'utf8')

test('weekly plan shift cards display line and part durations in hours', () => {
  assert.match(cards, /function formatHours\(minutes: number \| null\)/)
  assert.match(cards, /minutes \/ 60/)
  assert.match(cards, /jam/)
  assert.match(cards, /formatHours\(line\.totalMinutes\)/)
  assert.match(cards, /formatHours\(row\.totalMinutes\)/)
})

test('weekly plan shift card displays stored durations without relabeling cycle time', () => {
  assert.match(cards, /formatHours\(line\.totalMinutes\)/)
  assert.match(cards, /formatHours\(row\.totalMinutes\)/)
  assert.doesNotMatch(cards, /Cycle time/)
})
