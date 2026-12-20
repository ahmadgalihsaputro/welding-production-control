import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as weeklyPlanLib from '../src/lib/weeklyPlanLib'

type PreviewRunner = <T>(
  allowPartialBoxes: boolean,
  inFlight: { current: boolean },
  consume: () => void,
  request: (allowPartialBoxes: boolean) => Promise<T>,
) => Promise<T> | null

const runOneShotPreview = (weeklyPlanLib as unknown as {
  runOneShotPreview?: PreviewRunner
}).runOneShotPreview
const page = readFileSync(new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url), 'utf8')
const api = readFileSync(new URL('../src/lib/weeklyPlanApi.ts', import.meta.url), 'utf8')

function requireRunner(): PreviewRunner {
  assert.equal(typeof runOneShotPreview, 'function')
  return runOneShotPreview!
}

test('preview consumes each partial-box opt-in once and defaults later previews to full boxes', async () => {
  const run = requireRunner()
  let checkbox = false
  const inFlight = { current: false }
  const requests: boolean[] = []
  const preview = (choice: boolean) => run(
    choice,
    inFlight,
    () => { checkbox = false },
    async (allowPartialBoxes) => {
      requests.push(allowPartialBoxes)
      return allowPartialBoxes
    },
  )

  assert.equal(await preview(checkbox), false)
  checkbox = true
  assert.equal(await preview(checkbox), true)
  assert.equal(checkbox, false)
  assert.equal(await preview(checkbox), false)
  assert.equal(await preview(checkbox), false)
  assert.deepEqual(requests, [false, true, false, false])

  checkbox = true
  assert.equal(await preview(checkbox), true)
  assert.equal(checkbox, false)
  assert.deepEqual(requests, [false, true, false, false, true])
})

test('failed partial preview consumes its option and releases single-flight guard', async () => {
  const run = requireRunner()
  let checkbox = true
  const inFlight = { current: false }
  const first = run(
    checkbox,
    inFlight,
    () => { checkbox = false },
    async () => { throw new Error('preview failed') },
  )

  assert.ok(first)
  await assert.rejects(first, /preview failed/)
  assert.equal(checkbox, false)
  assert.equal(inFlight.current, false)

  const retry = run(
    checkbox,
    inFlight,
    () => { checkbox = false },
    async (allowPartialBoxes) => allowPartialBoxes,
  )
  assert.ok(retry)
  assert.equal(await retry, false)
})

test('double click spends one checkbox choice on at most one request', async () => {
  const run = requireRunner()
  const inFlight = { current: false }
  let checkbox = true
  let resolveFirst!: (value: boolean) => void
  const pending = new Promise<boolean>((resolve) => { resolveFirst = resolve })
  const requests: boolean[] = []
  const request = (allowPartialBoxes: boolean) => {
    requests.push(allowPartialBoxes)
    return pending
  }
  const consume = () => { checkbox = false }

  const first = run(checkbox, inFlight, consume, request)
  assert.ok(first)
  const second = run(true, inFlight, consume, request)
  assert.equal(second, null)
  assert.equal(checkbox, false)
  await Promise.resolve()
  assert.deepEqual(requests, [true])

  resolveFirst(true)
  assert.equal(await first, true)
  assert.equal(inFlight.current, false)
})

test('preview keeps full boxes in UI and does not leak partial option into requests', () => {
  const handler = page.slice(page.indexOf('const handleCalculate'), page.indexOf('// Persistence is prepared'))
  const persistHandler = page.slice(page.indexOf('const handlePersist'), page.indexOf('// Approval handler'))
  assert.match(handler, /setResult\(response\)/)
  assert.doesNotMatch(handler, /setResult\(null\)/)
  assert.match(handler, /runOneShotPreview\(false,[\s\S]*?\(\) => undefined,[\s\S]*calculateWeeklyPlan\(id\)/)
  assert.doesNotMatch(page, /allowPartialBoxes|Izinkan partial box/)
  assert.match(handler, /setCalculating\(true\)/)
  assert.match(page, /loading=\{calculating\}/)
  assert.match(page, /calculationInFlightRef = useRef\(false\)/)
  assert.doesNotMatch(persistHandler, /allowPartialBoxes/)
  assert.match(api, /if \(options\.allowPartialBoxes\) search\.set\('allowPartialBoxes', '1'\)/)
  assert.match(api, /if \(options\.persist\) search\.set\('persist', '1'\)/)
  assert.match(page, /const \[activeTab, setActiveTab\] = useState\('ringkasan'\)/)
})
