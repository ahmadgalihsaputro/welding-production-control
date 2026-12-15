// QA-only CDP driver for Stage 4 Phase 4 (Alokasi Part & Shift). Not app source.
// Drives headless Edge against the Vite dev server with the mock API.
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CDP = 'http://127.0.0.1:9333'
const APP = 'http://localhost:5174'
const OUT = resolve(fileURLToPath(new URL('.', import.meta.url)), 'screenshots')
mkdirSync(OUT, { recursive: true })

const list = await (await fetch(`${CDP}/json/list`)).json()
const page = list.find((t) => t.type === 'page' && t.url === 'about:blank') ?? list.find((t) => t.type === 'page')
if (!page) throw new Error('No Edge page target found')

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true })
  ws.addEventListener('error', rej, { once: true })
})

let nextId = 1
const pending = new Map()
const consoleErrors = []
const failedRequests = []

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data)
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) rej(new Error(msg.error.message))
    else res(msg.result)
    return
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(msg.params.exceptionDetails?.exception?.description ?? 'exception')
  }
  if (msg.method === 'Network.loadingFailed') {
    failedRequests.push(`${msg.params.errorText} ${msg.params.type}`)
  }
})

function send(method, params = {}) {
  const id = nextId++
  return new Promise((res, rej) => {
    pending.set(id, { res, rej })
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id)
        rej(new Error(`timeout: ${method}`))
      }
    }, 20000)
  })
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed')
  return r.result.value
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(expression, label, timeout = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await evaluate(expression)) return true
    await sleep(120)
  }
  throw new Error(`waitFor failed: ${label}`)
}

async function goto(url) {
  await send('Page.navigate', { url })
  await sleep(600)
  await waitFor(`document.readyState === 'complete'`, `load ${url}`)
  await sleep(400)
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(resolve(OUT, `${name}.png`), Buffer.from(r.data, 'base64'))
}

async function clickByText(text, selector = 'button') {
  const ok = await evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.trim().includes(${JSON.stringify(text)}))
    if (!el) return false
    el.click()
    return true
  })()`)
  if (!ok) throw new Error(`click not found: ${text}`)
}

const results = []
const body = () => evaluate(`document.body.innerText`)
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
}

await send('Page.enable')
await send('Runtime.enable')
await send('Network.enable')

// Login through the real form (mock API). Skip when a session persists.
await goto(`${APP}/login`)
await sleep(800)
const alreadyIn = await evaluate(`location.pathname !== '/login'`)
if (!alreadyIn) {
  await waitFor(`!!document.querySelector('#identifier')`, 'login form')
  await evaluate(`(() => {
    const set = (el, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set(document.querySelector('#identifier'), 'qa.admin')
    set(document.querySelector('#password'), 'qa-password')
    document.querySelector('form.auth-form').requestSubmit()
  })()`)
  await waitFor(`location.pathname === '/'`, 'login redirect', 15000)
}

// 1. Detail + calculate, then watch the part tab loading state.
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'calculate button')
await clickByText('Hitung (Preview)')
await clickByText('Alokasi Part & Shift', '[role="tab"]')
let partLoadingSeen = false
try {
  await waitFor(`document.body.innerText.includes('Menghitung alokasi part & shift')`, 'part loading', 2000)
  partLoadingSeen = true
} catch {
  partLoadingSeen = false
}
await shot('18-part-loading')
check('part loading state visible during calculation', partLoadingSeen)

// 2. Desktop part & shift allocation.
await waitFor(`document.body.innerText.includes('Tanggal produksi')`, 'part result', 20000)
await sleep(300)
await shot('19-part-desktop')
const text = await body()
check('five collect dates grouped', (text.match(/Tanggal produksi:/g) ?? []).length === 5)
check('production and collect dates shown separately', text.includes('Tanggal produksi:') && text.includes('Tanggal collect:'))
for (const label of [
  'Part number',
  'Shift',
  'Pcs',
  'Kanban',
  'Total menit',
  'Normal (menit)',
  'Overtime (menit)',
]) {
  check(`part column: ${label}`, text.toLowerCase().includes(label.toLowerCase()))
}
check('summary shift 1 total 1.380', text.includes('1.380'))
check('summary shift 2 total 570', text.includes('570'))
check('summary backlog total 550', text.includes('550'))
check('shift 1 and shift 2 badges render', text.includes('Shift 1') && text.includes('Shift 2'))
check('part with one shift renders one row', await evaluate(`(() => {
  const tables = [...document.querySelectorAll('table')].filter((t) => t.tHead?.textContent.includes('Shift'))
  return tables.length === 5 && tables[0].tBodies[0].rows.length === 2
})()`))
check('part with both shifts renders two rows for that part', await evaluate(`(() => {
  const tables = [...document.querySelectorAll('table')].filter((t) => t.tHead?.textContent.includes('Shift'))
  const rows = [...tables[2].tBodies[0].rows].map((r) => r.textContent)
  return rows.filter((r) => r.includes('5220AU50')).length === 2
})()`))
check('line name joined from plan line', text.includes('Line Assy Line 1') && text.includes('Line Assy Line 2'))
check('master data status badge for missing cycle time', text.includes('Master data kurang'))
check('backlog section separated from shift allocation', text.includes('Backlog (tidak dialokasikan)'))
check('backlog is not rendered as a shift row', await evaluate(`(() => {
  const tables = [...document.querySelectorAll('table')].filter((t) => t.tHead?.textContent.includes('Shift'))
  return tables.every((t) => !t.tBodies[0].textContent.includes('Backlog'))
})()`))
check('partial kanban legend visible', /parsial/i.test(text))
check('partial backlog unit flagged', /1 parsial/i.test(text))
check('no cross marks', !text.includes('✗'))
check('desktop part tab has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))

// 3. Error state on the part tab.
await goto(`${APP}/production/weekly-plan/plan-error`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'error plan calculate')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('QA simulated calculation failure')`, 'error message', 15000)
await clickByText('Alokasi Part & Shift', '[role="tab"]')
await sleep(250)
await shot('20-part-error')
const errorText = await body()
check('part error state shows backend message', errorText.includes('QA simulated calculation failure'))
check('part error state falls back to empty prompt', errorText.includes('Belum dihitung'))

// 4. Empty state (calculation returns no days).
await goto(`${APP}/production/weekly-plan/plan-empty`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'empty plan calculate')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('Validasi Invarian')`, 'empty plan result', 15000)
await clickByText('Alokasi Part & Shift', '[role="tab"]')
await sleep(250)
await shot('21-part-empty')
check('part empty state renders', (await body()).includes('Tidak ada alokasi part & shift'))

// 5. Mobile layout.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'mobile calculate')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('Validasi Invarian')`, 'mobile result', 20000)
await clickByText('Alokasi Part & Shift', '[role="tab"]')
await waitFor(`document.body.innerText.includes('Tanggal produksi')`, 'mobile part result', 15000)
await sleep(300)
await shot('22-part-mobile')
check('mobile part tab rendered', /part number/i.test(await body()))
check('mobile part tab has no page horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
check('part tables scroll inside their own wrapper', await evaluate(`(() => {
  const wraps = [...document.querySelectorAll('.table-wrap')]
  return wraps.length > 0 && wraps.every((w) => getComputedStyle(w).overflowX === 'auto')
})()`))
check('mobile stat cards are single-column', await evaluate(`(() => { const g = document.querySelector('.stat-grid'); return !!g && getComputedStyle(g).gridTemplateColumns.split(' ').length === 1 })()`))
await send('Emulation.clearDeviceMetricsOverride')

// Report.
const payload = {
  results,
  passed: results.filter((r) => r.ok).length,
  failed: results.filter((r) => !r.ok),
  consoleErrors,
  failedRequests,
}
writeFileSync(resolve(OUT, 'qa-result-phase4.json'), JSON.stringify(payload, null, 2))
console.log(JSON.stringify(payload, null, 2))
ws.close()
