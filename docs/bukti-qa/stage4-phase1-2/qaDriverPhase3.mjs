// QA-only CDP driver for Stage 4 Phase 3 (Alokasi Harian). Not app source.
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

// 1. Detail + calculate, then watch the daily tab loading state.
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'calculate button')
await clickByText('Hitung (Preview)')
await clickByText('Alokasi Harian', '[role="tab"]')
let dailyLoadingSeen = false
try {
  await waitFor(`document.body.innerText.includes('Menghitung alokasi harian')`, 'daily loading', 2000)
  dailyLoadingSeen = true
} catch {
  dailyLoadingSeen = false
}
await shot('13-daily-loading')
check('daily loading state visible during calculation', dailyLoadingSeen)

// 2. Desktop daily allocation table.
await waitFor(`document.body.innerText.includes('Tanggal produksi')`, 'daily result', 20000)
await sleep(300)
await shot('14-daily-desktop')
const text = await body()
check('five collect dates grouped', (text.match(/Tanggal produksi:/g) ?? []).length === 5)
check('production date and collect date shown as separate labels', text.includes('Tanggal produksi:') && text.includes('Tanggal collect:'))
check('dates render Indonesian date-only', text.includes('14 Des 2026') && !text.includes('T00:00'))
for (const label of [
  'Demand harian (pcs)',
  'Planned (pcs)',
  'Shift 1 (pcs)',
  'Shift 2 (pcs)',
  'Backlog (pcs)',
  'Total menit line',
  'Normal (menit)',
  'Overtime (menit)',
  'Spare normal (menit)',
  'Spare overtime (menit)',
  'Total spare (menit)',
]) {
  check(`daily column: ${label}`, text.toLowerCase().includes(label.toLowerCase()))
}
check('overload day demand 1.860', text.includes('1.860'))
check('overload day planned 1.310', text.includes('1.310'))
check('overload day shift split 680 / 570', text.includes('680') && text.includes('570'))
check('overload day backlog 550', text.includes('550'))
check('both line rows render on every date', await evaluate(`(() => {
  const bodies = [...document.querySelectorAll('.table-wrap table tbody')]
  return bodies.length === 5 && bodies.every((t) => t.rows.length === 2)
})()`))
check('line without allocation renders zeros', await evaluate(`(() => {
  const bodies = [...document.querySelectorAll('.table-wrap table tbody')]
  if (bodies.length !== 5) return false
  return bodies.every((t) => [...t.rows].some((r) => r.textContent.includes('5220BA42')))
})()`))
check('day status badges render', text.includes('Overload') && text.includes('Master Data Kurang'))
check('backend warning text renders', text.includes('Demand melebihi kapasitas'))
check('backend master data issue renders', text.includes('5220BA42: cycle time belum diisi'))
check('invariant rows have no cross marks', !text.includes('✗'))
check('weekly demand total not repeated per date', (text.match(/2\.500/g) ?? []).length === 1)
check('backlog and spare stay separate columns', text.includes('Backlog (pcs)') && text.includes('Total spare (menit)'))
check('desktop daily tab has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))

// 3. Error state on the daily tab.
await goto(`${APP}/production/weekly-plan/plan-error`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'error plan calculate')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('QA simulated calculation failure')`, 'error message', 15000)
await clickByText('Alokasi Harian', '[role="tab"]')
await sleep(250)
await shot('15-daily-error')
const errorText = await body()
check('daily error state shows backend message', errorText.includes('QA simulated calculation failure'))
check('daily error state falls back to empty prompt', errorText.includes('Belum dihitung'))

// 4. Empty state (calculation returns no days).
await goto(`${APP}/production/weekly-plan/plan-empty`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'empty plan calculate')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('Validasi Invarian')`, 'empty plan result', 15000)
await clickByText('Alokasi Harian', '[role="tab"]')
await sleep(250)
await shot('16-daily-empty')
check('daily empty state renders', (await body()).includes('Tidak ada alokasi harian'))

// 5. Mobile layout.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'mobile calculate')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('Validasi Invarian')`, 'mobile result', 20000)
await clickByText('Alokasi Harian', '[role="tab"]')
await waitFor(`document.body.innerText.includes('Tanggal produksi')`, 'mobile daily result', 15000)
await sleep(300)
await shot('17-daily-mobile')
check('mobile daily tab rendered', (await body()).toLowerCase().includes('demand harian (pcs)'))
check('mobile daily tab has no page horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
check('daily tables scroll inside their own wrapper', await evaluate(`(() => {
  const wraps = [...document.querySelectorAll('.table-wrap')]
  return wraps.length === 5 && wraps.every((w) => getComputedStyle(w).overflowX === 'auto')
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
writeFileSync(resolve(OUT, 'qa-result-phase3.json'), JSON.stringify(payload, null, 2))
console.log(JSON.stringify(payload, null, 2))
ws.close()
