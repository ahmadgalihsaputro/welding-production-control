// QA-only CDP driver for Stage 4 Phase 1 & 2. Not app source.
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

// 1. Login through the real form (mock API). Skip when a session persists.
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
await shot('01-login-redirect')

// 2. List page + Detail action.
await goto(`${APP}/production/weekly-plan`)
try {
  await waitFor(`document.body.innerText.includes('QA-WP-0001')`, 'list rows')
} catch (error) {
  await shot('debug-list-failure')
  const diag = {
    path: await evaluate('location.pathname'),
    text: (await evaluate('document.body.innerText')).slice(0, 1500),
    token: await evaluate(`localStorage.getItem('wpc.api-token.v1')`),
    session: await evaluate(`localStorage.getItem('wpc.session.v2')`),
    consoleErrors,
    failedRequests,
  }
  console.error(JSON.stringify(diag, null, 2))
  throw error
}
check('list page shows fixture plan', true)
check('Detail action present', await evaluate(`!!document.querySelector('button[aria-label="Detail QA-WP-0001"]')`))
await shot('02-list-desktop')
check('list period renders Indonesian date', (await body()).includes('14 Des 2026') && !(await body()).includes('T00:00'))
check('list has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
await evaluate(`document.querySelector('button[aria-label="Detail QA-WP-0001"]').click()`)
await waitFor(`location.pathname === '/production/weekly-plan/plan-qa-1'`, 'detail navigation')
await sleep(600)
await shot('03-detail-before-calculate')
check('detail shell shows 6 tabs', (await evaluate(`document.querySelectorAll('[role="tab"]').length`)) === 6)
check('overview empty state shown', await evaluate(`document.body.innerText.includes('Belum dihitung')`))

// 3. Loading state.
await clickByText('Hitung (Preview)')
let spinnerSeen = false
try {
  await waitFor(`!!document.querySelector('.spin')`, 'calculate spinner', 3000)
  spinnerSeen = true
} catch {
  spinnerSeen = false
}
await sleep(100)
await shot('04-calculate-loading')
check('loading state visible while calculating', spinnerSeen)

// 4. Calculation result (operationalReady=false).
await waitFor(`document.body.innerText.includes('Validasi Invarian')`, 'calculation result', 20000)
await sleep(300)
await shot('05-summary-desktop')
const text = await body()
check('operationalReady=false callout', text.includes('belum dapat dipakai sebagai rencana produksi resmi'))
check('overload banner shown', text.includes('Overload terdeteksi'))
check('master data warning shown', text.includes('Master data kurang'))
for (const label of ['Total Demand (pcs)', 'Teralokasi (pcs)', 'Backlog (pcs)', 'Shift 1 (pcs)', 'Shift 2 (pcs)', 'Overtime (menit)', 'Spare (menit)', 'Overload (menit)']) {
  check(`stat card: ${label}`, text.includes(label))
}
check('demand total formatted 2.500', text.includes('2.500'))
check('allocated total formatted 1.950', text.includes('1.950'))
check('shift 1 total formatted 1.380', text.includes('1.380'))
check('shift 2 total formatted 570', text.includes('570'))
check('overtime total formatted 570', text.includes('570'))
check('spare total formatted 2.320', text.includes('2.320'))
check('overload total formatted 550', text.includes('550'))
check('invariant plannedQtyPcs = s1Pcs + s2Pcs', text.includes('plannedQtyPcs = s1Pcs + s2Pcs'))
check('invariant allocated + backlog = demand', text.includes('allocated + backlog = demand'))
check('both invariants green', !text.includes('✗'))
check('weekly backlog 550 pcs', text.includes('550 pcs'))
check('preview not persisted notice', text.includes('belum tersimpan ke database') || text.includes('Hasil belum tersimpan'))
check('detail period renders Indonesian date', text.includes('14 Des 2026') && !text.includes('T00:00'))
check('desktop has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))

// 5. Tabs + real content (Phases 3–5 replaced the placeholders).
const placeholderByTab = {
  'Alokasi Harian': 'Tanggal produksi',
  'Alokasi Part & Shift': 'Shift 1 (pcs)',
  'Data Tersimpan': 'Belum ada data tersimpan',
}
for (const [tab, screenshot] of [
  ['Alokasi Harian', '06-tab-harian'],
  ['Alokasi Part & Shift', '07-tab-part'],
  ['Data Tersimpan', '08-tab-tersimpan'],
]) {
  await clickByText(tab, '[role="tab"]')
  await sleep(300)
  await shot(screenshot)
  check(`tab opens: ${tab}`, await evaluate(`[...document.querySelectorAll('[role="tab"]')].some((t) => t.getAttribute('aria-selected') === 'true' && t.textContent.includes(${JSON.stringify(tab)}))`))
  check(`${tab} content`, (await body()).includes(placeholderByTab[tab]))
}
check('saved-data tab shows empty state for unsaved plan', (await body()).includes('Belum ada data tersimpan'))

await clickByText('Ringkasan Kalkulasi', '[role="tab"]')
await sleep(300)
check('return to summary tab keeps result', (await body()).includes('Validasi Invarian'))

// 6. Back to list.
await evaluate(`history.back()`)
await waitFor(`location.pathname === '/production/weekly-plan'`, 'back to list')
await waitFor(`document.body.innerText.includes('QA-WP-0001')`, 'list rows after back', 10000)
await sleep(300)
check('back navigation returns to list', (await body()).includes('QA-WP-0001'))

// 7. Error state.
await goto(`${APP}/production/weekly-plan/plan-error`)
await waitFor(`!!document.querySelector('button')`, 'error plan page')
await sleep(600)
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('QA simulated calculation failure')`, 'error message', 15000)
await shot('09-error-state')
check('error state shows backend message', (await body()).includes('QA simulated calculation failure'))

// 8. Mobile layout.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await goto(`${APP}/production/weekly-plan`)
await waitFor(`document.body.innerText.includes('QA-WP-0001')`, 'mobile list')
await shot('10-list-mobile')
check('mobile list has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await sleep(600)
await shot('11-detail-mobile-empty')
await clickByText('Hitung (Preview)')
await waitFor(`document.body.innerText.includes('Validasi Invarian')`, 'mobile result', 20000)
await sleep(300)
await shot('12-summary-mobile')
check('mobile result rendered', (await body()).includes('Validasi Invarian'))
check('mobile summary has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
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
writeFileSync(resolve(OUT, 'qa-result.json'), JSON.stringify(payload, null, 2))
console.log(JSON.stringify(payload, null, 2))
ws.close()
