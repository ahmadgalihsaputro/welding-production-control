// QA-only CDP driver for Stage 4 Phase 6 (Approval Overload & Release tabs). Not app source.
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
const requests = []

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
  if (msg.method === 'Network.requestWillBeSent') {
    requests.push({ method: msg.params.request.method, url: msg.params.request.url })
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

// Login through the real form (mock API). Always start from a clean Admin
// session so a previous QA role switch cannot leak into this run.
await goto(`${APP}/login`)
await sleep(800)
await evaluate(`localStorage.clear()`)
await goto(`${APP}/login`)
await sleep(400)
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

// Load the saved plan fixture (has days with overload and master data missing).
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'saved plan load')

// 0. Pre-calculation: Approval & Release tabs must not crash and must show
// the empty state plus disabled actions (regression for the null-result path).
await clickByTab('Persetujuan Overload')
await sleep(200)
const preApprovalText = await body()
check('approval tab before calculate shows empty state', preApprovalText.includes('Belum dihitung'))
const preApprovalBtn = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Setujui Overload'))
  return btn ? btn.disabled : null
})()`)
check('approval button disabled before calculate', preApprovalBtn === true)
await clickByTab('Rilis Produksi')
await sleep(200)
const preReleaseText = await body()
check('release tab before calculate shows empty state', preReleaseText.includes('Belum dihitung'))
const preReleaseBtn = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Rilis Produksi') && !b.hasAttribute('role'))
  return btn ? { disabled: btn.disabled, title: btn.getAttribute('title') || '' } : null
})()`)
check('release button absent or disabled before calculate', preReleaseBtn === null || preReleaseBtn.disabled === true)
await clickByTab('Ringkasan Kalkulasi')
await sleep(200)

// Run calculation to populate preview state for Phase 6 tabs.
await evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)')).click()`)
await waitFor(`document.body.innerText.includes('Hasil kalkulasi')`, 'preview calculated', 30000)
await sleep(300)

// 1. Switch to "Persetujuan Overload" tab.
await clickByTab('Persetujuan Overload')
await sleep(300)
await shot('25-approval-desktop')

const approvalText = await body()
check('approval tab heading exists', approvalText.includes('Persetujuan Overload'))
check('approval tab shows stat: Hari Overload', approvalText.includes('Hari Overload'))
check('approval tab shows stat: Overload (menit)', approvalText.includes('Overload (menit)'))
check('approval tab shows stat: Backlog (pcs)', approvalText.includes('Backlog (pcs)'))
check('approval tab shows detail table header: TANGGAL PRODUKSI', approvalText.includes('TANGGAL PRODUKSI'))
check('approval tab shows detail table header: OVERLOAD (MENIT)', approvalText.includes('OVERLOAD (MENIT)'))

// Verify "Setujui Overload" button is disabled with tooltip.
const approvalBtnInfo = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Setujui Overload'))
  if (!btn) return { found: false }
  return {
    found: true,
    disabled: btn.disabled,
    title: btn.getAttribute('title') || btn.title
  }
})()`)
check('Setujui Overload button exists', approvalBtnInfo.found)
check('Setujui Overload button is disabled', approvalBtnInfo.disabled === true)
check('Setujui Overload tooltip explains reasons', !!approvalBtnInfo.title && approvalBtnInfo.title.includes('Endpoint approval/release belum tersedia'))

// 2. Switch to "Rilis Produksi" tab.
await clickByTab('Rilis Produksi')
await sleep(500)
// Wait for the button to render and have its title (which comes from getApprovalReleaseDisabledReasons)
// Add extra wait after tab switch
await sleep(600)
const beforeBtnRefresh = await evaluate(`document.querySelectorAll('button').length`)
await sleep(200)
const afterBtnRefresh = await evaluate(`document.querySelectorAll('button').length`)
if (beforeBtnRefresh !== afterBtnRefresh) {
  await sleep(500)
}

await shot('26-release-desktop')

const releaseText = await body()
check('release tab heading exists', releaseText.includes('Rilis Produksi'))
check('release tab shows stat cards', releaseText.includes('Total Dialokasikan') || releaseText.includes('Total Demand'))
check('release tab shows master data status callout', releaseText.includes('Belum ready untuk rilis') || releaseText.includes('Master Data'))

// Verify "Rilis Produksi" button is disabled with tooltip.
// Note: We need to find buttons INSIDE the content card, not the tab buttons themselves
const releaseBtnInfo = await evaluate(`(() => {
  // Find the main content card (not the tabs)
  const cards = [...document.querySelectorAll('.card')]
  // Find button inside a card that contains "Rilis Produksi"
  let btn = null
  for (const card of cards) {
    const found = [...card.querySelectorAll('button')].find(b => b.textContent.includes('Rilis Produksi') && !b.hasAttribute('role'))
    if (found) {
      btn = found
      break
    }
  }
  if (!btn) return { found: false }
  return {
    found: true,
    disabled: btn.hasAttribute('disabled'),
    disabledValue: btn.disabled,
    title: btn.getAttribute('title') || btn.title || ''
  }
})()`)
check('Rilis Produksi button exists', releaseBtnInfo.found)
check('Rilis Produksi button is disabled', releaseBtnInfo.disabled === true, JSON.stringify(releaseBtnInfo))
check('Rilis Produksi tooltip explains reasons', releaseBtnInfo.title.includes('Migrasi Stage 4 belum diterapkan') || releaseBtnInfo.title.includes('Endpoint approval/release'))

// 2b. Release statistics must come from the API, not invented values.
async function statValue(label) {
  return evaluate(`(() => {
    const card = [...document.querySelectorAll('.stat-card')].find((c) => {
      const l = c.querySelector('.stat-label')
      return l && l.textContent.trim() === ${JSON.stringify(label)}
    })
    return card ? card.querySelector('.stat-value').textContent.trim() : null
  })()`)
}

check('release stat: Total Demand matches plan demand (2.500)', (await statValue('Total Demand (pcs)')) === '2.500')
check('release stat: Terallokasi matches allocation lines (1.950)', (await statValue('Terallokasi (pcs)')) === '1.950')
check('release stat: Backlog matches summary backlog (550)', (await statValue('Backlog (pcs)')) === '550')
check('release stat: Overload matches overload minutes (550)', (await statValue('Overload (menit)')) === '550')

await clickByTab('Persetujuan Overload')
await sleep(200)
check('approval stat: Overload minutes is real overload (550)', (await statValue('Overload (menit)')) === '550')
check('approval stat: Hari Overload (1)', (await statValue('Hari Overload')) === '1')
check('approval stat: Total Backlog (pcs) (550)', (await statValue('Total Backlog (pcs)')) === '550')

// 3. Desktop layout check.
check('desktop approval/release tabs have no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))

// 4. Mobile layout check (390px).
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`, 'mobile plan load')
await evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)')).click()`)
await waitFor(`document.body.innerText.includes('Hasil kalkulasi')`, 'mobile preview calculated', 30000)
await sleep(300)

await clickByTab('Persetujuan Overload')
await sleep(300)
await shot('27-approval-mobile')
check('mobile approval tab rendered', (await body()).includes('Persetujuan Overload'))

await clickByTab('Rilis Produksi')
await sleep(300)
await shot('28-release-mobile')
check('mobile release tab rendered', (await body()).includes('Rilis Produksi'))
check('mobile page has no horizontal overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
await send('Emulation.clearDeviceMetricsOverride')

// 5. Cancelled plan: shows its actual status and offers no Admin actions.
await goto(`${APP}/production/weekly-plan/plan-cancelled`)
await waitFor(`document.body.innerText.includes('QA-WP-CANCELLED')`, 'cancelled plan loaded')
await sleep(300)
const cancelledText = await body()
check('cancelled plan shows Dibatalkan badge', cancelledText.includes('Dibatalkan'))
check('cancelled plan has no calculate action', !(await evaluate(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`)))
await clickByTab('Persetujuan Overload')
await sleep(200)
check('cancelled plan approval tab shows empty state', (await body()).includes('Belum dihitung'))
await clickByTab('Rilis Produksi')
await sleep(200)
check('cancelled plan release tab shows empty state', (await body()).includes('Belum dihitung'))

// Helper to sign in as a given mock user.
async function loginAs(identifier) {
  await evaluate(`localStorage.clear()`)
  await goto(`${APP}/login`)
  await waitFor(`!!document.querySelector('#identifier')`, `login form for ${identifier}`)
  await evaluate(`(() => {
    const set = (el, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set(document.querySelector('#identifier'), ${JSON.stringify(identifier)})
    set(document.querySelector('#password'), 'qa-password')
    document.querySelector('form.auth-form').requestSubmit()
  })()`)
  await waitFor(`location.pathname === '/'`, `login redirect for ${identifier}`, 15000)
  await sleep(300)
}

// 6. Non-Admin role must not reach the plan detail or its Admin actions.
await loginAs('qa.leader')
await goto(`${APP}/production/weekly-plan/plan-saved`)
await waitFor(`document.body.innerText.includes('Akses dibatasi')`, 'role guard shown')
await sleep(200)
const guardedText = await body()
check('non-admin sees access-restricted page', guardedText.includes('Akses dibatasi'))
check('non-admin has no calculate action', !(await evaluate(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Hitung (Preview)'))`)))
check('non-admin has no approval action', !(await evaluate(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Setujui Overload'))`)))
check('non-admin has no release action', !(await evaluate(`!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Rilis Produksi'))`)))

// Restore the Admin session so later QA drivers start from the same state.
await loginAs('qa.admin')

// 7. Activation gate: the UI must never call the persist/approval/release
// endpoints while STAGE4_PERSIST_ACTIVATED is false.
const persistCalls = requests.filter((r) => /\/api\//.test(r.url) && /[?&]persist=1|[?&]persistOverwrite=1/.test(r.url))
const approvalCalls = requests.filter((r) => /\/api\//.test(r.url) && /\/approve|\/approval|\/release/i.test(r.url))
const calculateCalls = requests.filter((r) => /\/api\/weekly-plan\/[^/]+\/calculate/.test(r.url))
check('no persist/overwrite request from UI', persistCalls.length === 0, JSON.stringify(persistCalls))
check('no approval/release request from UI', approvalCalls.length === 0, JSON.stringify(approvalCalls))
check('preview calculate requests were sent', calculateCalls.some((r) => r.method === 'POST'))
check(
  'all calculate requests are preview-only',
  calculateCalls.every((r) => r.method === 'OPTIONS' || (r.method === 'POST' && !/[?&]persist=1|[?&]persistOverwrite=1/.test(r.url))),
  JSON.stringify(calculateCalls),
)

// Summary of results
const passed = results.filter((r) => r.ok).length
const total = results.length
const report = {
  timestamp: new Date().toISOString(),
  total,
  passed,
  failed: total - passed,
  results,
  consoleErrors,
  failedRequests,
}
writeFileSync(resolve(OUT, 'qa-result-phase6.json'), JSON.stringify(report, null, 2))
console.log(`QA Phase 6 complete: ${passed}/${total} passed. Report written to qa-result-phase6.json`)
ws.close()
process.exit(passed === total ? 0 : 1)
