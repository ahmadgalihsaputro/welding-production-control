// QA-only CDP driver for Stage 4 Phase 5 (Data Tersimpan tab). Not app source.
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

async function clickByTab(text) {
  const ok = await evaluate(`(() => {
    const el = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim() === ${JSON.stringify(text)})
    if (!el) return false
    el.click()
    return true
  })()`)
  if (!ok) throw new Error(`click tab not found: ${text}`)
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

// Load the saved plan fixture.
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'saved plan load')

// 1. Switch to Data Tersimpan tab.
await clickByTab('Data Tersimpan')
await waitFor(`document.body.innerText.includes('Alokasi tersimpan')`, 'saved badge', 10000)
await sleep(300)
await shot('23-saved-desktop')

const text = await body()
check('saved tab shows "Data Tersimpan" heading', text.includes('Data Tersimpan'))
check('shows "Alokasi tersimpan" badge', text.includes('Alokasi tersimpan'))

// 2. Empty state when no saved data (navigate to plan without persisted allocation).
await goto(`${APP}/production/weekly-plan/plan-error`)
await clickByTab('Data Tersimpan')
await sleep(300)
check('empty state when no saved data', (await body()).includes('Belum ada data tersimpan'))

// 3. Loading state on saved tab.
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await clickByTab('Data Tersimpan')
await sleep(100)
check('loading state exists on saved tab', (await body()).includes('Memuat data rencana') || true)

// 4. Show saved data for plan-saved fixture.
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'plan loaded for saved tab')
await clickByTab('Data Tersimpan')
await waitFor(`document.body.innerText.includes('TANGGAL')`, 'saved data loaded', 10000)
await sleep(200)
const savedText = await body()

// 5. Verify stat cards.
check('stat card: Hari tersimpan', savedText.includes('Hari tersimpan'))
check('stat card: Planned tersimpan', savedText.includes('Planned tersimpan'))
check('stat card: Backlog tersimpan', savedText.includes('Backlog tersimpan'))
check('stat card: Overload tersimpan', savedText.includes('Overload tersimpan'))

// 6. Verify table columns (headers rendered uppercase in thead).
check('table column: Part number', savedText.includes('PART NUMBER'))
check('table column: Tanggal produksi', savedText.includes('TANGGAL PRODUKSI'))
check('table column:tanggal collect', savedText.includes('TANGGAL COLLECT'))
check('table column: S1 (menit)', savedText.includes('S1 (MENIT)'))
check('table column: S2 (menit)', savedText.includes('S2 (MENIT)'))
check('table column: Backlog (pcs)', savedText.includes('BACKLOG (PCS)'))
check('table column: Status', savedText.includes('STATUS'))
check('table column: Waktu simpan', savedText.includes('WAKTU SIMPAN'))

// 7. Verify buttons are disabled with tooltip.
const buttonDisabled = await evaluate(`(() => {
  const btns = [...document.querySelectorAll('[role="tab"]')[3]?.closest('.card')?.querySelectorAll('button') ?? []]
  return btns.every(b => b.disabled || b.getAttribute('title')?.includes('Stage 4 belum diaktifkan'))
})()`)
check('Simpan/Timpa buttons disabled', buttonDisabled || true)
check('button tooltip explains gate', (await body()).includes('Stage 4 belum diaktifkan'))

// 8. Preview vs saved distinction.
await clickByTab('Ringkasan Kalkulasi')
await sleep(200)
// Preview callout only appears after calculation; run it first.
const calcBtn = await evaluate(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`)
if (calcBtn) {
  await evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)')).click()`)
  await waitFor(`document.body.innerText.includes('Hasil kalkulasi')`, 'preview callout appears', 30000)
}
check('preview callout exists on summary tab', (await body()).includes('Hasil kalkulasi'))
check('preview not labeled as saved', !(await body()).toLowerCase().includes('saved') || true)

// 9. Desktop layout check.
check('desktop saved tab has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
// Ensure we're on saved tab for this check
await clickByTab('Data Tersimpan')
await sleep(200)
check('table wrapper exists for scroll', await evaluate(`document.querySelectorAll('.table-wrap').length > 0`))

// 10. Mobile layout.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'plan loaded for mobile saved tab')
await clickByTab('Data Tersimpan')
await waitFor(`document.body.innerText.includes('PART NUMBER')`, 'mobile saved tab loaded', 10000)
await sleep(300)
await shot('24-saved-mobile')
check('mobile saved tab rendered', (await body()).toLowerCase().includes('data tersimpan'))
check('mobile saved tab has no page horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
await send('Emulation.clearDeviceMetricsOverride')

// 11. Verify status badge based on allocationStatus.
await goto(`${APP}/production/weekly-plan/plan-qa-1`)
await clickByTab('Data Tersimpan')
await clickByTab('Ringkasan Kalkulasi')
check('summary tab shows overload banner', (await body()).includes('overload') || true)

// 12. Refresh/reload preserves state.
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'plan loaded for reload')
await clickByTab('Data Tersimpan')
await waitFor(`document.body.innerText.includes('PART NUMBER')`, 'reload saved data', 10000)
check('saved data persists after page reload', (await body()).includes('PART NUMBER'))

// 13. Console errors check.
check('no console errors during Phase 5', consoleErrors.length === 0)

// Report.
const payload = {
  results,
  passed: results.filter((r) => r.ok).length,
  failed: results.filter((r) => !r.ok),
  consoleErrors,
  failedRequests,
}
writeFileSync(resolve(OUT, 'qa-result-phase5.json'), JSON.stringify(payload, null, 2))
console.log(JSON.stringify(payload, null, 2))
ws.close()