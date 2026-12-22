/**
 * Isolated Stage 4 demo server.
 *
 * Opt-in only: start with WPC_STAGE4_DEMO=1.
 * No Prisma, no auth, no production routes, no production frontend change.
 * Uses the same pure allocation core as the production service.
 */

import express from 'express'
import { pathToFileURL } from 'node:url'
import { collectDatesInPeriod, distributeDays } from '../modules/weekly-plan/weeklyPlan.js'
import {
  computePlanAllocations,
  type DailyAllocation,
  type PlanningLineInput,
  type WeeklySummary,
} from '../modules/weekly-plan/productionPlanningCore.js'
import {
  DEMO_LABEL,
  DEMO_PARTS,
  isDemoEligible,
  isDemoEnabled,
} from './stage4DemoFixture.js'

export const DEMO_CALENDAR = { workdays: [1, 2, 3, 4, 5], holidays: [] as string[] }

interface DemoLineInput {
  partNumber: string
  customerCollectQty: number
  days?: { collectDate: string; customerCollectQty: number }[]
}

interface DemoDraft {
  id: string
  createdAt: string
  periodStart: string
  periodEnd: string
  lines: DemoLineInput[]
  dailyAllocations: DailyAllocation[]
  weeklySummary: WeeklySummary
  dailyDemandByDate: Record<string, number>
}

const MAX_DRAFTS = 20

function nextWeekRange(): { start: string; end: string } {
  const monday = new Date()
  monday.setUTCHours(0, 0, 0, 0)
  const day = monday.getUTCDay() || 7
  monday.setUTCDate(monday.getUTCDate() + (8 - day))
  const saturday = new Date(monday)
  saturday.setUTCDate(saturday.getUTCDate() + 5)
  return {
    start: monday.toISOString().slice(0, 10),
    end: saturday.toISOString().slice(0, 10),
  }
}

export function parseDemoInput(body: unknown): {
  periodStart: string
  periodEnd: string
  lines: DemoLineInput[]
} {
  if (typeof body !== 'object' || body === null) throw new Error('Body must be a JSON object.')
  const value = body as Record<string, unknown>
  const periodStart = String(value.periodStart ?? '')
  const periodEnd = String(value.periodEnd ?? '')
  if (!Array.isArray(value.lines) || value.lines.length === 0) {
    throw new Error('At least one plan line is required.')
  }

  const seen = new Set<string>()
  const lines = value.lines.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null) throw new Error(`Line ${index + 1} is invalid.`)
    const line = raw as Record<string, unknown>
    const partNumber = String(line.partNumber ?? '')
    const customerCollectQty = Number(line.customerCollectQty)
    if (!isDemoEligible(partNumber)) {
      throw new Error(`Part ${partNumber || '(empty)'} is not a demo Robot G Assy part.`)
    }
    if (seen.has(partNumber)) throw new Error(`Duplicate part ${partNumber}.`)
    seen.add(partNumber)
    if (!Number.isInteger(customerCollectQty) || customerCollectQty <= 0) {
      throw new Error(`Qty for ${partNumber} must be a positive integer.`)
    }
    return { partNumber, customerCollectQty }
  })

  // Reuse the production period helper so invalid dates/reversed ranges throw.
  collectDatesInPeriod(DEMO_CALENDAR, periodStart, periodEnd)
  return { periodStart, periodEnd, lines }
}

export function calculateDemoDraft(input: ReturnType<typeof parseDemoInput>): DemoDraft {
  const dates = collectDatesInPeriod(DEMO_CALENDAR, input.periodStart, input.periodEnd)
  if (dates.length === 0) throw new Error('No working days in the selected period.')

  const planningLines: PlanningLineInput[] = input.lines.map((line, index) => {
    const part = DEMO_PARTS.find((p) => p.partNumber === line.partNumber)!
    const lineId = `demo-line-${index + 1}`
    return {
      id: lineId,
      partNumber: part.partNumber,
      customerCollectQty: line.customerCollectQty,
      qtyPerKanban: part.packaging,
      cycleTimeSeconds: part.cycleTimeSeconds,
      days: distributeDays(line.customerCollectQty, dates, part.packaging).map((day) => ({
        id: `${lineId}-${day.collectDate}`,
        lineId,
        collectDate: day.collectDate,
        customerCollectQty: day.customerCollectQty,
      })),
    }
  })

  const { dailyAllocations, weeklySummary } = computePlanAllocations(planningLines, {
    activeShift: { s1Active: true, s2Active: true },
    workdays: DEMO_CALENDAR.workdays,
    holidays: DEMO_CALENDAR.holidays,
    allowPartialBoxes: true,
  })

  return {
    id: `DEMO-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    lines: input.lines,
    dailyAllocations,
    weeklySummary,
    dailyDemandByDate: planningLines.reduce((acc, line) => {
      line.days.forEach((day) => {
        acc[day.collectDate] = (acc[day.collectDate] || 0) + day.customerCollectQty
      })
      return acc
    }, {} as Record<string, number>)
  }
}

export function createDemoApp() {
  const app = express()
  const drafts: DemoDraft[] = []
  const range = nextWeekRange()

  app.use(express.json({ limit: '200kb' }))

  app.get('/', (_req, res) => {
    res.type('html').send(renderPage(range))
  })

  app.get('/api/fixtures', (_req, res) => {
    res.json({ demo: true, label: DEMO_LABEL, parts: DEMO_PARTS })
  })

  app.post('/api/calculate', (req, res) => {
    try {
      const input = parseDemoInput(req.body)
      const draft = calculateDemoDraft(input)
      drafts.unshift(draft)
      if (drafts.length > MAX_DRAFTS) drafts.length = MAX_DRAFTS
      res.json({ demo: true, label: DEMO_LABEL, draft })
    } catch (error) {
      res.status(400).json({ message: error instanceof Error ? error.message : 'Invalid input.' })
    }
  })

  app.get('/api/drafts', (_req, res) => {
    res.json({ demo: true, label: DEMO_LABEL, drafts })
  })

  app.get('/api/drafts/:id', (req, res) => {
    const draft = drafts.find((d) => d.id === req.params.id)
    if (!draft) return res.status(404).json({ message: 'Draft not found in demo memory.' })
    res.json({ demo: true, label: DEMO_LABEL, draft })
  })

  return app
}

function renderPage(range: { start: string; end: string }): string {
  const partRows = DEMO_PARTS.map(
    (part) => `<tr>
      <td>${part.partNumber}</td><td>${part.model}</td><td>${part.packaging}</td>
      <td>${part.cycleTimeSeconds}</td><td><code>${part.cycleTimeSource}</code></td>
      <td><input type="number" min="1" step="1" name="qty-${part.partNumber}" value="200"></td>
    </tr>`
  ).join('')

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stage 4 Demo — ${DEMO_LABEL}</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; background: #f6f7f9; color: #111; }
  .banner { background: #ff6600; color: #fff; padding: 12px 20px; font-weight: 700; letter-spacing: .02em; }
  main { max-width: 1200px; margin: 0 auto; padding: 20px; }
  section { background: #fff; border: 1px solid #d0d5dd; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  h2 { font-size: 16px; margin: 0 0 12px; }
  table { border-collapse: collapse; width: 100%; font-size: 14px; }
  th, td { border: 1px solid #e4e7ec; padding: 6px 8px; text-align: left; }
  th { background: #f2f4f7; }
  input[type=number] { width: 90px; }
  button { background: #ff6600; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; cursor: pointer; }
  .muted { color: #667085; font-size: 13px; }
  .status-OVERLOAD { color: #d92323; font-weight: 600; }
  .status-MASTER_DATA_MISSING { color: #b54708; font-weight: 600; }
  .status-KANBAN_FORCED_OVERTIME { color: #b54708; font-weight: 600; }
  pre { background: #101828; color: #d1fadf; padding: 12px; border-radius: 6px; overflow: auto; font-size: 12px; }
</style>
</head>
<body>
<div class="banner">${DEMO_LABEL} — demo internal, bukan rencana produksi resmi</div>
<main>
  <section>
    <h1>Stage 4 Weekly Production Planning — Demo</h1>
    <p class="muted">Algoritma sama dengan service produksi. Cycle time dummy, hanya untuk simulasi.
    Data tidak ditulis ke database. Draft hanya tersimpan di memori server demo.</p>
  </section>

  <section>
    <h2>Master Data Demo (DEMO_ONLY)</h2>
    <table>
      <thead><tr><th>Part</th><th>Model</th><th>Packaging</th><th>Cycle time (detik/pcs)</th><th>Sumber</th><th>Qty mingguan</th></tr></thead>
      <tbody>${partRows}</tbody>
    </table>
  </section>

  <section>
    <h2>Weekly Plan Demo</h2>
    <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:12px">
      <label>Period start <input type="date" id="periodStart" value="${range.start}"></label>
      <label>Period end <input type="date" id="periodEnd" value="${range.end}"></label>
      <button id="run">Hitung alokasi demo</button>
    </div>
    <p class="muted">Hari kerja: Senin–Jumat. Demand dibagi rata ke tanggal kerja seperti form produksi.</p>
    <p id="error" class="status-OVERLOAD"></p>
  </section>

  <section id="result-section" style="display:none">
    <h2>Hasil Demo</h2>
    <div id="summary"></div>
    <h2 style="margin-top:16px">Alokasi per hari</h2>
    <div id="days"></div>
    <h2 style="margin-top:16px">Per part per shift</h2>
    <div id="parts"></div>
  </section>

  <section>
    <h2>Draft demo tersimpan</h2>
    <div id="drafts" class="muted">Belum ada draft.</div>
  </section>
</main>
<script>
const LABEL = ${JSON.stringify(DEMO_LABEL)};
const PARTS = ${JSON.stringify(DEMO_PARTS)};
const fmt = (n) => Number.isFinite(n) ? n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : '-';
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function table(headers, rows) {
  return '<table><thead><tr>' + headers.map((h) => '<th>' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>';
}

function renderDraft(draft) {
  document.getElementById('result-section').style.display = 'block';

  // Summary totals
  const totalDemand = draft.lines.reduce((s, l) => s + l.customerCollectQty, 0)
  const totalS1 = draft.dailyAllocations.reduce((s, d) => s + d.lines.reduce((a, l) => a + l.s1Pcs, 0), 0)
  const totalS2 = draft.dailyAllocations.reduce((s, d) => s + d.lines.reduce((a, l) => a + l.s2Pcs, 0), 0)
  const totalPlanned = draft.dailyAllocations.reduce((s, d) => s + d.lines.reduce((a, l) => a + l.plannedQtyPcs, 0), 0)
  const totalBacklog = draft.weeklySummary.totalBacklogPcs
  const totalOvertime = draft.dailyAllocations.reduce(
    (s, d) => s + (d.s1Allocation?.overtimeMinutes || 0) + (d.s2Allocation?.overtimeMinutes || 0), 0
  )
  const totalSpare = draft.dailyAllocations.reduce(
    (s, d) => s + (d.s1Allocation?.totalSpareMinutes || 0) + (d.s2Allocation?.totalSpareMinutes || 0), 0
  )

  document.getElementById('summary').innerHTML = table(
    ['Total demand', 'Total allocated', 'Total backlog', 'Total S1 pcs', 'Total S2 pcs', 'Total overtime', 'Total spare (mnt)', 'Status'],
    [[
      fmt(totalDemand), fmt(totalPlanned), fmt(totalBacklog),
      fmt(totalS1), fmt(totalS2), fmt(totalOvertime), fmt(totalSpare),
      '<span class="status-' + esc(draft.weeklySummary.daysWithOverload > 0 ? 'OVERLOAD' : 'OK') + '">' +
        (draft.weeklySummary.daysWithOverload > 0 ? 'ADA OVERLOAD' : 'OK') + '</span>'
    ]]
  )

  // Validation row
  const validation = []
  const plannedEqS1S2 = totalPlanned === totalS1 + totalS2
  const demandEqAllocBacklog = totalDemand === totalPlanned + totalBacklog
  validation.push(
    plannedEqS1S2
      ? '<span style="color:#2e8540">✓ plannedQtyPcs = S1 + S2</span>'
      : '<span style="color:#d92323">✗ plannedQtyPcs ≠ S1 + S2</span>'
  )
  validation.push(
    demandEqAllocBacklog
      ? '<span style="color:#2e8540">✓ demand = allocated + backlog</span>'
      : '<span style="color:#d92323">✗ demand ≠ allocated + backlog</span>'
  )

  document.getElementById('days').innerHTML = table(
    ['Tanggal', 'Status', 'Daily demand', 'Total menit', 'S1 pcs', 'S2 pcs', 'plannedQtyPcs', 'Backlog pcs',
     'Overtime (mnt)', 'Overload (mnt)', 'Spare (mnt)', 'Warnings'],
    draft.dailyAllocations.map((d) => {
      const dailyDemand = draft.dailyDemandByDate[d.collectDate] || 0
      const s1Pcs = d.lines.reduce((s, l) => s + l.s1Pcs, 0)
      const s2Pcs = d.lines.reduce((s, l) => s + l.s2Pcs, 0)
      const plannedPcs = d.lines.reduce((s, l) => s + l.plannedQtyPcs, 0)
      const backlogPcs = d.lines.reduce((s, l) => s + l.backlogPcs, 0)
      const overtime = (d.s1Allocation?.overtimeMinutes || 0) + (d.s2Allocation?.overtimeMinutes || 0)
      const overload = d.overloadMinutes
      const spare = (d.s1Allocation?.totalSpareMinutes || 0) + (d.s2Allocation?.totalSpareMinutes || 0)
      return [
        esc(d.productionDate),
        '<span class="status-' + esc(d.allocationStatus) + '">' + esc(d.allocationStatus) + '</span>',
        fmt(dailyDemand),
        fmt(d.totalMinutes),
        fmt(s1Pcs), fmt(s2Pcs), fmt(plannedPcs), fmt(backlogPcs),
        fmt(overtime), fmt(overload), fmt(spare),
        esc(d.warnings.join('; ') || '-')
      ]
    })
  ) + '<div style="margin-top:8px;padding:6px 12px;background:#f2f4f7;font-size:13px">' + validation.join(' • ') + '</div>'
  const rows = [];
  for (const d of draft.dailyAllocations) {
    for (const p of d.partShiftAllocations) {
      rows.push([esc(d.productionDate), esc(p.partNumber), 'S' + p.shift, p.totalPcs, fmt(p.totalMinutes), fmt(p.normalMinutes), fmt(p.overtimeMinutes)]);
    }
  }
  document.getElementById('parts').innerHTML = rows.length
    ? table(['Tanggal', 'Part', 'Shift', 'Pcs', 'Total menit', 'Normal menit', 'Overtime menit'], rows)
    : '<p class="muted">Tidak ada unit teralokasi.</p>';
}

async function refreshDrafts() {
  const res = await fetch('/api/drafts');
  const data = await res.json();
  const el = document.getElementById('drafts');
  el.innerHTML = data.drafts.length
    ? '<ul>' + data.drafts.map((d) => '<li><button data-id="' + esc(d.id) + '">' + esc(d.id) + '</button> ' + esc(d.createdAt) + ' — ' + esc(d.periodStart) + ' s/d ' + esc(d.periodEnd) + '</li>').join('') + '</ul>'
    : 'Belum ada draft.';
  el.querySelectorAll('button[data-id]').forEach((btn) => btn.addEventListener('click', async () => {
    const one = await (await fetch('/api/drafts/' + btn.dataset.id)).json();
    renderDraft(one.draft);
    window.scrollTo({ top: document.getElementById('result-section').offsetTop, behavior: 'smooth' });
  }));
}

document.getElementById('run').addEventListener('click', async () => {
  const error = document.getElementById('error');
  error.textContent = '';
  const lines = PARTS.map((p) => ({
    partNumber: p.partNumber,
    customerCollectQty: Number(document.querySelector('[name="qty-' + p.partNumber + '"]').value)
  }));
  try {
    const res = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodStart: document.getElementById('periodStart').value,
        periodEnd: document.getElementById('periodEnd').value,
        lines
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Request gagal.');
    renderDraft(data.draft);
    await refreshDrafts();
  } catch (e) {
    error.textContent = e.message;
  }
});

refreshDrafts();
</script>
</body>
</html>`
}

function main() {
  if (!isDemoEnabled()) {
    console.error('Stage 4 demo is opt-in only.')
    console.error('Start it with: WPC_STAGE4_DEMO=1 npm run demo:stage4')
    console.error('PowerShell:   $env:WPC_STAGE4_DEMO=1; npm run demo:stage4')
    process.exit(1)
  }
  const port = Number(process.env.WPC_STAGE4_DEMO_PORT) || 4300
  createDemoApp().listen(port, '127.0.0.1', () => {
    console.log(`${DEMO_LABEL}`)
    console.log(`Demo server: http://127.0.0.1:${port}`)
    console.log('No database, no auth, no production routes.')
  })
}

const entry = process.argv[1]
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main()
}
