# Kanban Preview and Direct Print Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Satu layout preview Kanban untuk dua halaman dan cetak langsung tanpa dialog ke dua printer yang diizinkan.

**Architecture:** Komponen `KanbanLabelPreview` menjadi satu-satunya tampilan label. Browser merender label yang sama ke PNG, lalu backend melakukan spool ke printer Windows melalui PowerShell. Izin cetak diperbaiki di `authorizePrint` dan route produksi.

**Tech Stack:** React 18, TypeScript, Vite, Express 4, Node `child_process`, PowerShell `System.Drawing.Printing`, `qrcode.react`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-23-kanban-preview-and-direct-print-design.md`

## Global Constraints

- Branch tetap `wpc-p1-p3-audit-fixes`. Tidak push, tidak merge.
- TDD wajib: test harus terlihat gagal sebelum kode produksi ditulis.
- Jangan menulis data ke schema `public`. Untuk uji DB, pakai `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/wpc?schema=wpc_audit`.
- Printer yang diizinkan hanya `RICOH MP C4504` dan `EPSON L360 Series`.
- Logo: `frontend/src/assets/aska_icon.png`, tampil di pojok kanan atas preview.
- Pakai komponen yang sudah ada: `Badge`, `Button`, `Callout`, `QRCodeSVG`, `api.post`.
- Laporan akhir bahasa Indonesia dengan kolom `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`.
- Status online Device Management tidak masuk rencana ini.

## Review Focus

- Nama printer di luar allowlist harus ditolak sebelum perintah spool dijalankan → test `rejects an unlisted printer` di Task 3.
- `operator_sub_assy` dan `operator_both` harus lolos pada area sendiri, tapi tetap ditolak di area lain → test Task 2.
- Kedua halaman preview harus benar-benar memakai komponen bersama, bukan JSX ganda → test Task 1.
- Tombol cetak tidak boleh lagi memanggil `window.print()` → test Task 4.
- Kegagalan spooler atau backend tidak boleh mengubah status Kanban menjadi gagal cetak → test sumber Task 4 memastikan `printKanban` dipanggil sebelum spool, spoolgagal hanya menampilkan pesan.

---

### Task 1: Komponen preview label bersama

**Files:**
- Create: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Modify: `frontend/src/pages/settings/PrintingPage.tsx:378-436`
- Modify: `frontend/src/pages/master/KanbanConfigPage.tsx:521-553`
- Modify: `frontend/src/styles/pages.css:744-833`
- Test: `frontend/tests/kanbanLabelPreview.test.ts`

**Interfaces:**
- Consumes: `KanbanConfigRecord`, `QRCodeSVG`, `Badge`, `aska_icon.png`.
- Produces: `KanbanLabelData` dan `KanbanLabelPreview({ data }: { data: KanbanLabelData })`.

```ts
export interface KanbanLabelData {
  kanbanType: string
  partType: string
  partNumber: string
  model: string
  line: string
  process: string
  quantity: number
  storeLocation: string
  nextProcess: string
  printerName: string
  payload: string
  operator?: string
  shift?: number
}
```

- [ ] **Step 1: Tulis test gagal**

`frontend/tests/kanbanLabelPreview.test.ts` harus berisi:

```ts
test('both kanban previews render the shared label component', () => {
  for (const path of [
    '../src/pages/settings/PrintingPage.tsx',
    '../src/pages/master/KanbanConfigPage.tsx',
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.ok(source.includes('<KanbanLabelPreview'), `${path} must use the shared component`)
    assert.ok(!source.includes('<QRCodeSVG'), `${path} must not keep inline label QR`)
  }
})

test('shared label renders the company logo at the top right', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("import askaLogo from '../../assets/aska_icon.png'"))
  assert.ok(source.includes('kanban-label-preview__logo'))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && npx tsx --test tests/kanbanLabelPreview.test.ts`
Expected: FAIL karena file komponen belum ada dan halaman belum memakainya.

- [ ] **Step 3: Buat komponen dan pakai di dua halaman**

Buat `KanbanLabelPreview` dengan layout: header kiri `WPC · KANBAN` + `Badge`, logo kanan, PN, baris `model · line / process`, delapan detail (`Qty`, `Operator`/`Line produksi`, `Shift`/`Line proses`, `Store Location`/`Jenis`, `Process`/`Model`, `Next Process`/`Lokasi`, `Printer`, dan `Status`), QR kanan. Halaman settings memetakan `previewConfig` ke `KanbanLabelData` dengan `operator`/`shift` kosong. Halaman master memetakan `previewConfig` dan `previewPart`. Hapus JSX preview lama yang diganti.

- [ ] **Step 4: Tambah CSS logo**

Di `pages.css`, tambahkan aturan untuk `.kanban-label-preview__logo { width: 46px; max-height: 28px; object-fit: contain; }` dan pastikan header label memakai flex row dengan logo di kanan.

- [ ] **Step 5: Jalankan test sampai lulus**

Run: `cd frontend && npx tsx --test tests/kanbanLabelPreview.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/ui/KanbanLabelPreview.tsx frontend/src/pages/settings/PrintingPage.tsx frontend/src/pages/master/KanbanConfigPage.tsx frontend/src/styles/pages.css frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: share kanban label preview"
```

### Task 2: Perbaiki izin cetak operator

**Files:**
- Modify: `backend/src/lib/queueAccess.ts:38-51`
- Modify: `backend/src/routes/production.ts:352-356`
- Test: `backend/tests/printAccess.test.ts`

**Interfaces:**
- Consumes: `authorizePrint` existing signature.
- Produces: sama, dengan aturan peran baru.

- [ ] **Step 1: Tulis test gagal**

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizePrint } from '../src/lib/queueAccess'

const assy = { line: 'L1', type: 'Assy', partNumber: 'PN-1' }
const subAssy = { line: 'L1', type: 'Sub_Assy', partNumber: 'PN-2' }
const area = (type: string) => [{ line: 'L1', type, partNumbers: [] }]

test('sub assy operator may print its own area', () => {
  assert.deepEqual(authorizePrint('operator_sub_assy', subAssy, area('Sub_Assy')), { ok: true })
})

test('both operator may print assy and sub assy areas', () => {
  assert.deepEqual(authorizePrint('operator_both', assy, area('Assy')), { ok: true })
  assert.deepEqual(authorizePrint('operator_both', subAssy, area('Sub_Assy')), { ok: true })
})

test('operator may not print another area type', () => {
  assert.equal(authorizePrint('operator_assy', subAssy, area('Sub_Assy')).ok, false)
  assert.equal(authorizePrint('operator_sub_assy', assy, area('Assy')).ok, false)
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd backend && npx tsx --test tests/printAccess.test.ts`
Expected: FAIL pada dua test pertama.

- [ ] **Step 3: Ubah `authorizePrint`**

Izinkan `operator_assy`, `operator_sub_assy`, `operator_both` lewat `matchesOperatorArea`, dengan `leader` tetap `ok`. Peran lain ditolak.

- [ ] **Step 4: Ubah route cetak produksi**

`POST /queue/:id/print` cukup memakai `authenticate`, lalu `authorizePrint`. Hapus `requireRole('operator_assy', 'leader')` agar keputusan izin hanya satu sumber.

- [ ] **Step 5: Jalankan test sampai lulus**

Run: `cd backend && npx tsx --test tests/printAccess.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/queueAccess.ts backend/src/routes/production.ts backend/tests/printAccess.test.ts
git commit -m "fix: allow qualified operators to print kanban"
```

### Task 3: Spooler cetak lokal di backend

**Files:**
- Create: `backend/src/lib/printSpool.ts`
- Create: `backend/src/routes/printing.ts`
- Modify: `backend/src/app.ts:40-49`
- Test: `backend/tests/printSpool.test.ts`

**Interfaces:**
- Consumes: Node `child_process.execFile`, `fs`, `path`.
- Produces: `spoolPngToPrinter(input: { printer: string; pngBase64: string }, runner?: (command: string, args: string[]) => Promise<void>): Promise<void>` dan router `printingRoutes`.

- [ ] **Step 1: Tulis test gagal**

```ts
test('rejects an unlisted printer before running a command', async () => {
  let called = false
  await assert.rejects(
    spoolPngToPrinter(
      { printer: 'Microsoft Print to PDF', pngBase64: 'iVBORw0KGgo=' },
      async () => { called = true },
    ),
    /Printer is not allowed/,
  )
  assert.equal(called, false)
})

test('spools an allowed printer with an exact printer name', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=' },
    async (command, args) => { calls.push({ command, args }) },
  )
  assert.equal(calls.length, 1)
  assert.ok(calls[0].args.join(' ').includes('RICOH MP C4504'))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd backend && npx tsx --test tests/printSpool.test.ts`
Expected: FAIL karena modul belum ada.

- [ ] **Step 3: Implementasi spooler**

Simpan base64 PNG ke `os.tmpdir()`, jalankan `powershell.exe` dengan skrip `System.Drawing.Printing.PrintDocument`, `PrinterSettings.PrinterName`, event `PrintPage` menggambar gambar ke `e.MarginBounds`, lalu hapus file di `finally`. Allowlist tepat dua nama printer. Gunakan runner injected bila ada, default `execFile`.

- [ ] **Step 4: Implementasi route**

`POST /api/printing/spool` dengan `authenticate`, schema `{ printer: z.string(), pngBase64: z.string().min(100) }`. Return `{ ok: true }`. Error spooler jadi 502 dengan pesan jelas. Mount di `app.ts`.

- [ ] **Step 5: Jalankan test sampai lulus**

Run: `cd backend && npx tsx --test tests/printSpool.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/printSpool.ts backend/src/routes/printing.ts backend/src/app.ts backend/tests/printSpool.test.ts
git commit -m "feat: add local kanban label spooler"
```

### Task 4: Cetak langsung dari halaman produksi

**Files:**
- Create: `frontend/src/lib/printingApi.ts`
- Create: `frontend/src/lib/kanbanLabelImage.ts`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx:213-251`
- Modify: `frontend/src/styles/pages.css:1404-1433`
- Test: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `KanbanLabelData`, `QRCodeCanvas`, `askaLogo`, `api.post`.
- Produces: `spoolKanbanLabel(printer: string, pngBase64: string): Promise<void>` dan `createKanbanLabelPng(data: KanbanLabelData, qrCanvas: HTMLCanvasElement): Promise<string>`.

- [ ] **Step 1: Tulis test gagal**

```ts
test('production print sends PNG to the local spooler instead of window.print', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('createKanbanLabelPng'))
  assert.ok(source.includes('spoolKanbanLabel'))
  assert.ok(source.includes('RICOH MP C4504'))
  assert.ok(source.includes('EPSON L360 Series'))
  assert.ok(!source.includes('window.print()'))
})

test('printing api posts to the backend spool endpoint', () => {
  const source = readFileSync(
    new URL('../src/lib/printingApi.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("api.post<{ ok: boolean }>('/printing/spool'"))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && npx tsx --test tests/directPrint.test.ts`
Expected: FAIL.

- [ ] **Step 3: Render PNG label**

`createKanbanLabelPng` membuat canvas 900×1300, mengisi latar putih, memuat `askaLogo` sebagai `Image`, menggambar header, detail, dan `qrCanvas` di kanan. Kembalikan `canvas.toDataURL('image/png').split(',')[1]`.

- [ ] **Step 4: Tambah API frontend**

`spoolKanbanLabel` memanggil `api.post<{ ok: boolean }>('/printing/spool', { printer, pngBase64 })`.

- [ ] **Step 5: Ubah modal cetak**

Pakai `KanbanLabelPreview` untuk label tampilan. Tambah hidden `QRCodeCanvas` dengan payload sama. Tambah select printer berisi dua nama yang diizinkan, default `RICOH MP C4504`. Tombol `Cetak label` memanggil `createKanbanLabelPng`, lalu `spoolKanbanLabel`, dan menampilkan pesan sukses/gagal. Hapus `window.print()`. Perbarui CSS `@media print` agar tidak dipakai alur ini.

- [ ] **Step 6: Jalankan test sampai lulus**

Run: `cd frontend && npx tsx --test tests/directPrint.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/lib/printingApi.ts frontend/src/lib/kanbanLabelImage.ts frontend/src/pages/production/ProductionQueuePage.tsx frontend/src/styles/pages.css frontend/tests/directPrint.test.ts
git commit -m "feat: print kanban directly to local printer"
```

### Task 5: Verifikasi dan uji cetak fisik

**Files:** tidak ada perubahan produksi.

**Interfaces:** konsumsi semua task di atas.

- [ ] **Step 1: Jalankan seluruh test**

Run: `cd backend && npm test`
Expected: PASS semua test backend.

Run: `cd frontend && npx tsx --test tests/*.test.ts`
Expected: PASS semua test frontend.

- [ ] **Step 2: Typecheck dan build**

Run: `cd backend && npm run typecheck && npm run build`
Expected: PASS.

Run: `cd frontend && npm run typecheck && npm run build`
Expected: PASS.

- [ ] **Step 3: Siapkan lingkungan uji**

Jalankan backend dengan `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/wpc?schema=wpc_audit`, `CORS_ORIGIN=http://localhost:5173`, `PORT=4000`. Jalankan frontend Vite di port 5173. Pastikan printer `RICOH MP C4504` dan `EPSON L360 Series` online di Windows.

- [ ] **Step 4: Uji preview**

Buka `/settings/printing` dan `/master/kanban`. Pastikan QR di kanan, logo di kanan atas, dan detail sama.

- [ ] **Step 5: Uji izin**

Login sebagai `operator.assy`, buka antrean area Assy, klik cetak ke `RICOH MP C4504`. Ulangi sebagai `operator.subassy` pada area Sub_Assy ke `EPSON L360 Series`. Keduanya harus berhasil. Coba role di luar area harus tetap ditolak.

- [ ] **Step 6: Uji printer ditolak**

Kirim `POST /api/printing/spool` dengan `printer: "Microsoft Print to PDF"` memakai token operator. Expected: 4xx, tidak ada kertas keluar.

- [ ] **Step 7: Laporan**

Tulis laporan bahasa Indonesia dengan tabel kolom wajib. Sertakan bukti test, hasil cetak fisik, dan keterangan jika printer tertentu sedang offline.

- [ ] **Step 8: Commit dokumen bukti bila ada**

```bash
git add docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md
git commit -m "docs: add kanban preview and print test report"
```
