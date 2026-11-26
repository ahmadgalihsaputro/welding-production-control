# QR Kanban Hanya Part Number Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** QR label Kanban hanya berisi part number, dan scan produksi tetap membuat request dengan data dari `CompletedBox` tersimpan.

**Architecture:** Komponen preview mengganti nilai `QRCodeCanvas` dari `data.payload` menjadi `data.partNumber` uppercase; kanvas QR yang sama dipakai preview, uji cetak, dan spool. Backend menambah resolver async: JSON Kanban tetap lewat jalur lama, kode polos dicocokkan ke `ProductionPart` aktif, lalu dipetakan ke satu `CompletedBox` belum terpakai. Payload kanonik box itu diteruskan ke `createProductionScanRequest`, sehingga validasi, deduplikasi, dan audit tidak berubah.

**Tech Stack:** TypeScript, Express, Prisma 5, React, `qrcode.react`, Node test runner (`tsx --test`).

**Spec:** `docs/superpowers/specs/2026-11-26-kanban-qr-part-number-only-design.md`

## Global Constraints

- TDD wajib: test ditulis dan terbukti gagal sebelum implementasi.
- Preview, uji cetak, dan spool produksi memakai renderer PNG yang sama.
- Kontrak `POST /printing/spool` tetap `{ printerId, pngBase64 }`.
- Schema database tidak diubah. JSON lengkap tetap di `CompletedBox.kanban`.
- `getKanbanPartType` tetap membaca part type hanya dari JSON; test `backend/tests/scan.test.ts` harus tetap hijau.
- Izin scan dan supplier path tidak diubah.
- Tidak ada push. Branch kerja: `main` di workspace utama, `wpc-p1-p3-audit-fixes` di worktree.
- Jangan klaim QR terbaca tanpa bukti pemindaian fisik.

## Review Focus

- QR JSON lama tetap dipindai seperti sebelumnya — Task 3 test `resolveKanbanScanCode` untuk payload JSON dan test `backend/tests/scan.test.ts`.
- Part produksi polos tanpa `CompletedBox` harus ditolak jelas, bukan masuk supplier — Task 2 test seleksi null dan Task 3 test sumber untuk cabang `error`.
- Box pertama sudah dipakai harus dilewati ke box berikutnya — Task 2 test `selectKanbanCode`.
- Part polos yang bukan part produksi tetap lewat jalur supplier dengan kode asli — Task 3 test resolver non-produksi.
- Part dengan beberapa model harus memilih konfigurasi sesuai model pada box — Task 2 test `configsByModel`.
- QR yang dicetak harus part number, bukan JSON — Task 1 test komponen.

---

### Task 1: QR preview memakai part number

**Files:**
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx:104`
- Test: `frontend/tests/kanbanLabelPreview.test.ts:16-27`

**Interfaces:**
- Consumes: `KanbanLabelData.partNumber` dari `KanbanLabelPreview.tsx:8-24`.
- Produces: `QRCodeCanvas value={data.partNumber.trim().toUpperCase()}`. Tidak ada field baru.

- [ ] **Step 1: Write the failing test**

Ubah test `shared preview renders the same PNG that is spooled` di `frontend/tests/kanbanLabelPreview.test.ts`. Ganti baris `assert.ok(source.includes('value={data.payload}'))` dengan:

```ts
  assert.ok(source.includes('value={data.partNumber.trim().toUpperCase()}'), 'QR must encode only the part number')
  assert.ok(!source.includes('value={data.payload}'), 'QR must not encode the full JSON payload')
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts`
Expected: FAIL pada assertion QR part number.

- [ ] **Step 3: Implement perubahan satu baris**

Di `frontend/src/components/ui/KanbanLabelPreview.tsx`, ganti:

```tsx
        <QRCodeCanvas ref={setQrCanvas} value={data.payload} size={360} level="M" />
```

dengan:

```tsx
        <QRCodeCanvas ref={setQrCanvas} value={data.partNumber.trim().toUpperCase()} size={360} level="M" />
```

Biarkan `payloadKey = JSON.stringify(data)` dan semua pemanggilan `createKanbanLabelPng` apa adanya.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/KanbanLabelPreview.tsx frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: encode only part number in kanban QR"
```

---

### Task 2: Helper kanonisasi dan pemilihan box Kanban

**Files:**
- Modify: `backend/src/lib/scan.ts:119-132`
- Test: `backend/tests/qrPartNumberScan.test.ts` (baru)

**Interfaces:**
- Consumes: `kanbanBarcodeSchema` dari `backend/src/lib/scan.ts:12-25`, `getKanbanPartType` dari `:57`.
- Produces:
  - `canonicalKanbanPayload(barcode, part, config): string`
  - `selectKanbanCode(boxes, usedPayloads, part, configsByModel): string | null`
  - `type KanbanPartRef = { partNumber: string; line: string; type: string; process: string }`
  - `type KanbanConfigRef = { storeLocation: string; kanbanType: string; nextProcess: string }`

- [ ] **Step 1: Write the failing tests**

Buat `backend/tests/qrPartNumberScan.test.ts`. Pakai fixture canonical yang sama dengan `backend/tests/kanbanDedup.test.ts:17-30`. Tulis empat test:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=public'

const { canonicalKanbanPayload, selectKanbanCode } = await import('../src/lib/scan.js')

const part = { partNumber: 'P-1', line: 'A1', type: 'Assy', process: 'WELD' }
const store = 'STORE'
const config = { storeLocation: store, kanbanType: 'KD', nextProcess: 'PAINT' }
const canonical = JSON.stringify({
  version: 1,
  partNumber: 'P-1',
  line: 'A1',
  qty: 40,
  operator: 'Scan Operator',
  shift: 1,
  model: 'M-1',
  storeLocation: store,
  kanbanType: 'KD',
  partType: 'Assy',
  process: 'WELD',
  nextProcess: 'PAINT',
})

function box(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b-1',
    kanban: JSON.stringify({
      version: 1,
      partNumber: 'p-1',
      line: 'A1',
      qty: 40,
      operator: ' Print Operator ',
      shift: 1,
      model: 'm-1',
      storeLocation: store,
      kanbanType: 'KD',
      partType: 'Assy',
      process: 'WELD',
      nextProcess: 'PAINT',
      ...overrides,
    }),
  }
}

test('canonical payload uses Master Part and config values', () => {
  const parsed = {
    version: 1 as const,
    partNumber: 'p-1',
    line: 'A1',
    qty: 40,
    operator: ' Print Operator ',
    shift: 1 as const,
    model: 'm-1',
    storeLocation: store,
    kanbanType: 'KD' as const,
    partType: 'Assy' as const,
    process: 'WELD',
    nextProcess: 'PAINT',
  }
  assert.equal(canonicalKanbanPayload(parsed, part, config), canonical)
})

test('selection skips a used box and returns the next unused box', () => {
  const first = box()
  const second = box({ operator: 'Other Operator' })
  const result = selectKanbanCode(
    [first, second],
    new Set([canonical]),
    part,
    new Map([['M-1', config]]),
  )
  assert.ok(result)
  assert.notEqual(result, canonical)
  assert.deepEqual(JSON.parse(result!).operator, 'Other Operator')
})

test('selection returns null when every box is used', () => {
  assert.equal(
    selectKanbanCode([box()], new Set([canonical]), part, new Map([['M-1', config]])),
    null,
  )
})

test('selection ignores malformed box payloads and honors model config', () => {
  const bad = { id: 'bad', kanban: '{not-json' }
  const otherConfig = { storeLocation: 'STORE2', kanbanType: 'Reguler', nextProcess: 'QC' }
  const result = selectKanbanCode(
    [bad, box({ model: 'M-2', storeLocation: 'STORE2', kanbanType: 'Reguler', nextProcess: 'QC' })],
    new Set(),
    part,
    new Map([['M-1', config], ['M-2', otherConfig]]),
  )
  assert.ok(result)
  assert.equal(JSON.parse(result!).storeLocation, 'STORE2')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx --no-install tsx --test tests/qrPartNumberScan.test.ts`
Expected: FAIL dengan "does not provide an export named `canonicalKanbanPayload`".

- [ ] **Step 3: Implement helper di `backend/src/lib/scan.ts`**

Tambah tipe `KanbanPartRef`, `KanbanConfigRef`, dan fungsi:

```ts
export function canonicalKanbanPayload(
  barcode: z.infer<typeof kanbanBarcodeSchema>,
  part: KanbanPartRef,
  config: KanbanConfigRef,
): string
```

Fungsi menghasilkan `JSON.stringify` dengan kunci dan urutan persis seperti blok `canonicalBarcode` lama di `:119-132`: `version`, `partNumber` uppercase, `line` dari `part.line`, `qty`, `operator` trim, `shift`, `model` uppercase, `storeLocation`/`kanbanType`/`nextProcess` dari `config`, `partType`/`process` dari `part`.

Tambah:

```ts
export function selectKanbanCode(
  boxes: Array<{ kanban: string }>,
  usedPayloads: Set<string>,
  part: KanbanPartRef,
  configsByModel: Map<string, KanbanConfigRef>,
): string | null
```

Loop `boxes` sesuai urutan caller. Untuk tiap box: `JSON.parse`, validasi dengan `kanbanBarcodeSchema.safeParse`, ambil config dari `configsByModel.get(model.trim().toUpperCase())`, hitung `canonicalKanbanPayload`. Jika config ada dan canonical belum ada di `usedPayloads`, kembalikan canonical. Jika tidak ada yang cocok, kembalikan `null`.

Di `createProductionScanRequest`, ganti blok `canonicalBarcode = JSON.stringify({...})` dengan pemanggilan `canonicalKanbanPayload(barcode, part, config)`. Pastikan nilai sama persis.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx --no-install tsx --test tests/qrPartNumberScan.test.ts tests/kanbanDedup.test.ts tests/scan.test.ts`
Expected: PASS semua.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scan.ts backend/tests/qrPartNumberScan.test.ts
git commit -m "feat: add kanban code canonicalization and box selection"
```

---

### Task 3: Resolver kode polos dan wiring route scan

**Files:**
- Modify: `backend/src/lib/scan.ts` (tambah resolver setelah `selectKanbanCode`)
- Modify: `backend/src/routes/scan.ts:82-96`
- Test: `backend/tests/qrPartNumberScan.test.ts`

**Interfaces:**
- Consumes: `selectKanbanCode` dan `canonicalKanbanPayload` dari Task 2; `prisma` dari `backend/src/lib/prisma.js`.
- Produces:

```ts
export interface ResolvedScanCode {
  partType: 'Assy' | 'Sub_Assy' | null
  code: string
  error?: string
}
export async function resolveKanbanScanCode(rawCode: string): Promise<ResolvedScanCode>
```

- [ ] **Step 1: Write the failing tests**

Tambah di `backend/tests/qrPartNumberScan.test.ts`:

```ts
const { resolveKanbanScanCode } = await import('../src/lib/scan.js')

test('JSON kanban code is passed through unchanged', async () => {
  const json = box().kanban
  assert.deepEqual(await resolveKanbanScanCode(json), {
    partType: 'Assy',
    code: json,
  })
})

test('plain part number that is not an active production part stays a supplier code', async () => {
  const result = await resolveKanbanScanCode('PART-TIDAK-ADA-123')
  assert.equal(result.partType, null)
  assert.equal(result.code, 'PART-TIDAK-ADA-123')
  assert.equal(result.error, undefined)
})
```

Tambah test sumber di file yang sama:

```ts
test('scan route resolves the code before role authorization', () => {
  const source = readFileSync(new URL('../src/routes/scan.ts', import.meta.url), 'utf8')
  assert.ok(source.includes('resolveKanbanScanCode(scanned.code)'))
  assert.ok(source.indexOf('resolveKanbanScanCode') < source.indexOf('authorizeScanRole'))
  assert.ok(source.includes('createProductionScanRequest(resolved.code, actor)'))
  assert.ok(source.includes('createSupplierQueueRequest(scanned.code, actor'))
  assert.ok(source.includes('Tidak ada box Kanban untuk'))
})
```

Tambah `import { readFileSync } from 'node:fs'` di bagian atas test.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx --no-install tsx --test tests/qrPartNumberScan.test.ts`
Expected: FAIL karena `resolveKanbanScanCode` belum ada.

- [ ] **Step 3: Implement resolver**

Di `backend/src/lib/scan.ts`, tambah `resolveKanbanScanCode(rawCode)`:

1. `const code = rawCode.trim()`. Jika `getKanbanPartType(code)` bukan null, kembalikan `{ partType, code }`.
2. `const partNumber = code.toUpperCase()`. Cari `prisma.productionPart.findUnique({ where: { partNumber } })`. Jika tidak ada, `status !== 'active'`, atau tipe bukan `Assy`/`Sub_Assy`, kembalikan `{ partType: null, code }`.
3. Ambil `completedBox.findMany({ where: { partNumber }, orderBy: { completedAt: 'asc' } })`, `kanbanPartConfig.findMany({ where: { partNumber } })`, dan `productionRequest.findMany({ where: { partNumber }, select: { barcodePayload: true } })`.
4. Bangun `configsByModel` dari `config.model.toUpperCase()` dan `usedPayloads` dari `barcodePayload` non-null.
5. Panggil `selectKanbanCode(boxes, usedPayloads, part, configsByModel)`. Jika hasil bukan null, kembalikan `{ partType: part.type, code: hasil }`.
6. Jika null, kembalikan `{ partType: part.type, code, error: \`Tidak ada box Kanban untuk ${partNumber} yang siap discan.\` }`. Pesan menyatakan semua box sudah discan atau belum ada box cetak.

Di `backend/src/routes/scan.ts`, ganti blok `const partType = getKanbanPartType(scanned.code)` dengan:

```ts
      const resolved = await resolveKanbanScanCode(scanned.code)
      if (resolved.error) {
        return res.status(409).json({ message: resolved.error })
      }
      const partType = resolved.partType
```

Lalu di cabang produksi, ganti `createProductionScanRequest(scanned.code, actor)` menjadi `createProductionScanRequest(resolved.code, actor)`. Cabang supplier tetap memakai `scanned.code`. Import `resolveKanbanScanCode`, hapus import `getKanbanPartType` jika tidak dipakai lagi.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx --no-install tsx --test tests/*.test.ts`
Expected: PASS, termasuk `scan.test.ts` lama.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/scan.ts backend/src/routes/scan.ts backend/tests/qrPartNumberScan.test.ts
git commit -m "feat: resolve plain part-number kanban scans"
```

---

### Task 4: Verifikasi penuh dan catatan rollout

**Files:**
- Modify: `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md`
- Verify: backend + frontend, typecheck, build, probe UI `5173`

**Interfaces:**
- Consumes: perubahan Task 1–3.
- Produces: catatan T85 dan bukti verifikasi.

- [ ] **Step 1: Run full verification**

Run dari workspace utama:

```bash
cd backend && npx --no-install tsx --test tests/*.test.ts
cd ../frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build
git diff --check
```

Expected: backend 97+ test PASS, frontend 72+ test PASS, typecheck PASS, build PASS, `git diff --check` bersih.

- [ ] **Step 2: Probe UI produksi**

Jalankan `node 'C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-main-ui-probe.mjs'` dan konfirmasi `hasPreview: true`, kartu EPSON/RICOH tampil, `buttonGap: 8`. Tambah pemeriksaan bahwa permintaan `src/components/ui/KanbanLabelPreview.tsx` dari Vite mengandung `value={data.partNumber.trim().toUpperCase()}`.

- [ ] **Step 3: Tulis catatan T85**

Tambah baris tabel T85 di laporan: QR hanya part number, resolver scan, hasil test, hasil probe. Nyatakan eksplisit tidak ada uji pemindaian fisik.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md
git commit -m "docs: record part-number-only kanban QR rollout"
```
