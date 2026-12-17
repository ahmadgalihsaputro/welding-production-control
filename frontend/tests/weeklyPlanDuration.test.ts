import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync(new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url), 'utf8')

test('weekly plan summary and accumulated line durations display hours', () => {
  assert.match(page, /return \(minutes \/ 60\)\.toFixed\(2\)/)
  assert.match(page, /formatMinutesAsHours\(result\.weeklySummary\.totalMinutes\)/)
  assert.match(page, /formatMinutesAsHours\(agg\.totalMinutes\)/)
  assert.match(page, /durasi .*formatMinutesAsHours/)
})

test('weekly plan daily duration displays hours and cycle time stays seconds per piece', () => {
  assert.match(page, /formatMinutesAsHours\(alloc\.totalMinutes\)/)
  assert.match(page, /formatMinutesAsHours\(line\.totalMinutes\)/)
  assert.match(page, /Cycle time \{line\.cycleTimeSeconds \?\? '—'\} detik/)
})
