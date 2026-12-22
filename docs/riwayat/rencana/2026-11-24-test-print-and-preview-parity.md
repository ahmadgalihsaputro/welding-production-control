# Test Print dan Kesamaan Preview–Cetak Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Leader bisa menguji cetak label dari Settings dengan ukuran global tersimpan, dan preview di aplikasi menampilkan PNG yang sama persis dengan hasil cetak.

**Architecture:** Satu fungsi `createKanbanLabelPng` jadi sumber gambar untuk preview dan spool. Rasio gambar mengikuti `labelSize` yang tersimpan. Backend menghapus margin default dan menggambar PNG ke seluruh halaman kertas. Tombol uji only-leader memanggil endpoint spool yang sudah ada dengan `printerId`.

**Tech Stack:** React 18 + TypeScript, Vite, `qrcode.react`, Node `node:test`, Express + Zod, PowerShell `System.Drawing.Printing`, Playwright Core untuk verifikasi browser.

**Spec:** `docs/superpowers/specs/2026-11-24-test-print-and-preview-parity-design.md`

## Global Constraints

- TDD wajib: test harus gagal lebih dulu sebelum kode produksi ditulis.
- Izin cetak tetap `operator_assy`, `operator_sub_assy`, `operator_both`, `leader`. Admin tidak boleh mencetak.
- Uji cetak memakai nilai `labelSize` dan `copies` yang tersimpan di `AppSetting`; tidak ada override dari form.
- Jangan menulis schema `public`. Uji database hanya di `wpc_audit`.
- Jangan klaim ukuran atau keterbacaan fisik PASS tanpa pengukuran dan pemindaian nyata.
- UI memakai komponen dan pola yang sudah ada (`Button`, `Callout`, `t(...)`, `device-card__foot`).
- Branch tetap `wpc-p1-p3-audit-fixes`. Jangan push, jangan merge.
- Laporan akhir bahasa Indonesia dengan kolom `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`.
- Instruksi ke pengguna diberikan satu per satu.

## Review Focus

- Margin default 100 hundredths-inch: tanpa perbaikan, gambar menyusut jauh di bawah ukuran kertas. Test di Task 1 memaksa `Margins(0, 0, 0, 0)` dan `PageBounds`.
- `copies` di luar rentang: test lama di Task 1 tetap memaksa clamp 1..10 setelah perubahan skrip.
- Admin menekan uji cetak: tombol harus tersembunyi dan backend tetap 403. Test di Task 4 dan verifikasi live di Task 5.
- Printer offline atau tanpa `windowsPrinterName`: backend harus tetap menolak 400; tombol UI dinonaktifkan untuk printer bukan `online`. Test di Task 4.
- Payload preview versus payload cetak: keduanya harus memakai `data.payload` yang sama, bukan QR contoh baru. Test source di Task 3.

---

### Task 1: Cetak memakai seluruh area kertas

**Files:**
- Modify: `backend/tests/printSpool.test.ts`
- Modify: `backend/src/lib/printSpool.ts:67-89`

**Interfaces:**
- Consumes: `spoolPngToPrinter(input: SpoolInput, runner?: SpoolRunner)` yang sudah ada.
- Produces: skrip PowerShell dengan `System.Drawing.Printing.Margins(0, 0, 0, 0)` dan `DrawImage($script:labelImage, $e.PageBounds)`. Tidak ada `$e.MarginBounds`.

- [ ] **Step 1: Tambah test yang gagal**

Tambah di `backend/tests/printSpool.test.ts`:

```ts
test('prints to the full page without default inch margins', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=', labelSize: '60x80' },
    async (_command, args) => { calls.push({ command: _command, args }) },
  )
  const script = calls[0].args[3]
  assert.equal(script.includes('System.Drawing.Printing.Margins(0, 0, 0, 0)'), true)
  assert.equal(script.includes('DrawImage($script:labelImage, $e.PageBounds)'), true)
  assert.equal(script.includes('$e.MarginBounds'), false)
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd backend && npm test`
Expected: FAIL pada test "prints to the full page without default inch margins".

- [ ] **Step 3: Ubah skrip spool**

Di `backend/src/lib/printSpool.ts`, setelah baris `$doc.DefaultPageSettings.PaperSize = $paper`, tambahkan:

```ts
'  $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)',
```

Lalu ganti `$e.Graphics.DrawImage($script:labelImage, $e.MarginBounds)` menjadi `$e.Graphics.DrawImage($script:labelImage, $e.PageBounds)`. Biarkan `PaperSize`, `Copies`, dan `add_PrintPage` apa adanya.

- [ ] **Step 4: Jalankan seluruh test backend**

Run: `cd backend && npm test`
Expected: PASS, termasuk test lama label size, copies, dan clamp.

- [ ] **Step 5: Commit**

```bash
git add backend/tests/printSpool.test.ts backend/src/lib/printSpool.ts
git commit -m "fix: spool labels to the full printable page"
```

### Task 2: Rasio gambar mengikuti ukuran label

**Files:**
- Create: `frontend/src/lib/kanbanLabelSize.ts`
- Create: `frontend/tests/kanbanLabelSize.test.ts`
- Modify: `frontend/src/lib/kanbanLabelImage.ts:1-20`
- Modify: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `PrintingSettings['labelSize']` dari `frontend/src/lib/settingsApi.ts`.
- Produces: `labelImageSize(labelSize: LabelSize): { width: number; height: number }`, dan `createKanbanLabelPng(data: KanbanLabelData, qrCanvas: HTMLCanvasElement, labelSize: LabelSize): Promise<string>`. Argumen ketiga opsional dengan default `'100x150'` agar pemanggil lama tetap bekerja.

- [ ] **Step 1: Tulis test yang gagal**

Buat `frontend/tests/kanbanLabelSize.test.ts`:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LABEL_IMAGE_SIZES, labelImageSize } from '../src/lib/kanbanLabelSize'

test('label PNG aspect follows paper size', () => {
  assert.deepEqual(LABEL_IMAGE_SIZES, {
    '100x150': { width: 900, height: 1350 },
    '80x100': { width: 900, height: 1125 },
    '60x80': { width: 900, height: 1200 },
  })
  assert.deepEqual(labelImageSize('60x80'), { width: 900, height: 1200 })
})
```

Tambah di `frontend/tests/directPrint.test.ts`:

```ts
test('label PNG renderer accepts the saved label size', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("import { labelImageSize, type LabelSize } from './kanbanLabelSize'"))
  assert.ok(source.includes('labelSize: LabelSize = \'100x150\''))
  assert.ok(source.includes('labelImageSize(labelSize)'))
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelSize.test.ts tests/directPrint.test.ts`
Expected: FAIL karena modul `kanbanLabelSize` belum ada.

- [ ] **Step 3: Buat modul ukuran**

Buat `frontend/src/lib/kanbanLabelSize.ts` dengan `LabelSize = PrintingSettings['labelSize']`, konstanta `LABEL_IMAGE_SIZES` sesuai test, dan fungsi `labelImageSize` yang mengembalikan entri tersebut.

- [ ] **Step 4: Ubah renderer PNG**

Di `frontend/src/lib/kanbanLabelImage.ts`, hapus konstanta `WIDTH`/`HEIGHT` level modul. Impor `labelImageSize` dan `LabelSize`. Tambahkan parameter ketiga `labelSize: LabelSize = '100x150'` pada `createKanbanLabelPng`. Di dalam fungsi, turunkan `const { width: WIDTH, height: HEIGHT } = labelImageSize(labelSize)`. Biarkan semua koordinat menggambar, `drawImage(logo, WIDTH - ...)`, dan fallback operator apa adanya.

- [ ] **Step 5: Jalankan test frontend yang terpilih**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelSize.test.ts tests/directPrint.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/kanbanLabelSize.ts frontend/tests/kanbanLabelSize.test.ts frontend/src/lib/kanbanLabelImage.ts frontend/tests/directPrint.test.ts
git commit -m "feat: size label PNG by paper dimensions"
```

### Task 3: Preview menampilkan PNG hasil cetak yang sama

**Files:**
- Modify: `frontend/tests/kanbanLabelPreview.test.ts`
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Modify: `frontend/src/styles/pages.css:764-773`

**Interfaces:**
- Consumes: `createKanbanLabelPng(data, qrCanvas, labelSize)` dan `getPrintingSettings()` dari Task 2 serta kode yang sudah ada.
- Produces: komponen `KanbanLabelPreview({ data }: { data: KanbanLabelData })` yang merender `<img className="kanban-label-preview__image">` dari PNG. Interface `KanbanLabelData` tetap diekspor dan tidak berubah.

- [ ] **Step 1: Ganti test preview lama dengan yang gagal**

Di `frontend/tests/kanbanLabelPreview.test.ts`, ganti dua test "shared label renders the company logo at the top right" dan "shared label renders a Status detail cell" dengan:

```ts
test('shared preview renders the same PNG that is spooled', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('createKanbanLabelPng'))
  assert.ok(source.includes('QRCodeCanvas'))
  assert.ok(source.includes('getPrintingSettings'))
  assert.ok(source.includes('value={data.payload}'))
  assert.ok(source.includes('kanban-label-preview__image'))
  assert.ok(!source.includes('QRCodeSVG'))
})

test('spooled PNG keeps the company logo and Status detail', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(/drawImage\(logo,\s*WIDTH -/.test(source))
  assert.ok(source.includes("['Status'"))
})
```

Biarkan test "both kanban previews render the shared label component" dan "Kanban form preview uses the shared label instead of inline markup" apa adanya.

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts`
Expected: FAIL pada test "shared preview renders the same PNG that is spooled".

- [ ] **Step 3: Tulis ulang komponen preview**

Di `frontend/src/components/ui/KanbanLabelPreview.tsx`, pertahankan `export interface KanbanLabelData` apa adanya. Ganti isi komponen dengan alur:

- muat `getPrintingSettings()` sekali saat mount;
- simpan canvas QR dari `<QRCodeCanvas ref={setQrCanvas} value={data.payload} size={360} level="M" />` di dalam wrapper `display: none`;
- setelah canvas dan pengaturan tersedia, panggil `createKanbanLabelPng(data, qrCanvas, settings.labelSize)` dan simpan `data:image/png;base64,${base64}`;
- gunakan `JSON.stringify(data)` sebagai kunci dependency effect agar objek baru tidak memicu render ulang tanpa perubahan isi;
- batasi update state dengan flag `active` pada cleanup effect;
- render `<img className="kanban-label-preview__image" src={png} alt="Kanban label" />` bila PNG sudah ada, jika tidak render teks "Memuat preview label…".

Hapus impor `Badge` dan `QRCodeSVG` serta seluruh markup HTML lama. Jangan hapus komentar yang ada.

- [ ] **Step 4: Tambah style gambar**

Di `frontend/src/styles/pages.css` tepat setelah blok `.kanban-label-preview { ... }`, tambahkan:

```css
.kanban-label-preview__image {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 6px;
}
```

- [ ] **Step 5: Jalankan test preview dan typecheck frontend**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts && npm run typecheck`
Expected: PASS keduanya.

- [ ] **Step 6: Commit**

```bash
git add frontend/tests/kanbanLabelPreview.test.ts frontend/src/components/ui/KanbanLabelPreview.tsx frontend/src/styles/pages.css
git commit -m "feat: render kanban preview from the spooled PNG"
```

### Task 4: Tombol uji cetak leader-only di Settings

**Files:**
- Create: `frontend/tests/testPrint.test.ts`
- Modify: `frontend/src/pages/settings/PrintingPage.tsx`

**Interfaces:**
- Consumes: `spoolKanbanLabel(printerId: string, pngBase64: string): Promise<void>` dari `frontend/src/lib/printingApi.ts`; `createKanbanLabelPng` dari Task 2; `hasRole` dari `useAuth()`.
- Produces: tombol "Uji cetak" pada tiap kartu printer aktif, tampil hanya bila `hasRole('leader')`. Handler mengirim `printer.id` dan PNG dari `kanbanLabelData` dengan `settings.labelSize`.

- [ ] **Step 1: Tulis test yang gagal**

Buat `frontend/tests/testPrint.test.ts`:

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
  'utf8',
)

test('settings page exposes a leader-only test print action', () => {
  assert.ok(source.includes('useAuth'))
  assert.ok(source.includes("hasRole('leader')"))
  assert.ok(source.includes('Uji cetak'))
  assert.ok(source.includes('Uji cetak memakai akun leader'))
  assert.ok(source.includes('QRCodeCanvas'))
})

test('test print spools the saved settings to the selected device', () => {
  assert.ok(source.includes('createKanbanLabelPng(kanbanLabelData'))
  assert.ok(source.includes('settings.labelSize'))
  assert.ok(source.includes('spoolKanbanLabel(printer.id'))
  assert.ok(source.includes('printer.windowsPrinterName'))
  assert.ok(source.includes('sizeLabel[settings.labelSize]'))
  assert.ok(source.includes('settings.copies'))
})

test('test print button is disabled for offline printers', () => {
  assert.ok(source.includes("printer.status !== 'online'"))
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/testPrint.test.ts`
Expected: FAIL pada test pertama.

- [ ] **Step 3: Implementasi tombol**

Di `frontend/src/pages/settings/PrintingPage.tsx`:

- tambahkan `useAuth` dari contexts dan ambil `hasRole`;
- tambahkan `QRCodeCanvas` dari `qrcode.react`, `createKanbanLabelPng`, dan `spoolKanbanLabel`;
- tambahkan ref canvas tersembunyi untuk `kanbanLabelData` (ukuran 360, value `kanbanLabelData.payload`), gunakan pola yang sama seperti `ProductionQueuePage.tsx`;
- tambahkan state `testingId: string | null`;
- tambahkan `handleTestPrint(printer: DeviceRecord)`: kembalikan lebih awal bila tidak ada `kanbanLabelData`, `settings`, atau canvas; hasilkan PNG dengan `settings.labelSize`; panggil `spoolKanbanLabel(printer.id, png)`; notifikasi sukses memuat `printer.windowsPrinterName`, `sizeLabel[settings.labelSize]`, dan `settings.copies`; tangani error dengan `describeApiError`;
- di `device-card__foot` atau tepat setelahnya, render `Button` "Uji cetak" hanya bila `hasRole('leader')`, dengan `loading={testingId === printer.id}` dan `disabled={printer.status !== 'online' || testingId !== null}`;
- bila bukan leader, tampilkan teks pendek "Uji cetak memakai akun leader." di bagian daftar printer.

Jangan menambah endpoint backend dan jangan mengirim ukuran dari form.

- [ ] **Step 4: Jalankan test frontend lengkap**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts`
Expected: PASS semua, termasuk test lama.

- [ ] **Step 5: Typecheck dan build frontend**

Run: `cd frontend && npm run typecheck && npm run build`
Expected: EXIT 0, Vite build selesai tanpa error.

- [ ] **Step 6: Commit**

```bash
git add frontend/tests/testPrint.test.ts frontend/src/pages/settings/PrintingPage.tsx
git commit -m "feat: add leader-only label test print"
```

### Task 5: Verifikasi penuh dan laporan akhir

**Files:**
- Modify: `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md`
- Modify: `.superpowers/sdd/2026-11-23-printer-registration-and-label-size/progress.md`

**Interfaces:**
- Consumes: seluruh perubahan Task 1–4.

- [ ] **Step 1: Jalankan verifikasi otomatis penuh**

Run:

```bash
cd backend && npm test && npm run typecheck && npm run build
cd ../frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build
```

Expected: backend test semua PASS, frontend test semua PASS, typecheck dan build EXIT 0. Catat jumlah test ke dalam laporan.

- [ ] **Step 2: Verifikasi browser worktree**

Pastikan server worktree masih aktif di port `4100`/`5123`. Login sebagai `leader`, buka `/settings/printing`, ambil screenshot, buka form Kanban Configuration, ambil screenshot. Periksa geometri `.kanban-label-preview__image`: QR ada di kanan, rasio gambar mengikuti `labelSize` yang tersimpan, dan tombol "Uji cetak" tampil. Simpan screenshot baru bernomor `12` dan `13`.

- [ ] **Step 3: Uji cetak langsung sebagai leader**

Simpan `labelSize=60x80` dan `copies=2` sebagai leader. Klik "Uji cetak" pada `RICOH MP C4504`. Periksa HTTP 200, event `Microsoft-Windows-PrintService/Operational` ID 307, dan tidak ada stderr PowerShell. Ulangi untuk `EPSON L360 Series`. Catat `Document`, nama printer, dan `Pages printed` apa adanya.

- [ ] **Step 4: Validasi penolakan**

Coba uji cetak dengan printer offline dan dengan akun admin. Expected: offline ditolak 400 oleh backend; admin tidak melihat tombol dan tetap 403 bila endpoint dipanggil langsung.

- [ ] **Step 5: Tulis laporan**

Tambah bagian baru pada laporan dengan tabel kolom `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`. Cantumkan hasil otomatis, geometri preview, uji spool leader, penolakan admin/offline. Tandai pengukuran kertas dan pemindaian QR fisik sebagai `BLOCKED` sampai pengguna melaporkan hasilnya.

- [ ] **Step 6: Update ledger dan commit**

Tambah keputusan dan status ke `.superpowers/sdd/2026-11-23-printer-registration-and-label-size/progress.md`, lalu commit semua perubahan laporan. Jangan push, jangan merge.

## Self-Review

- Spec coverage: tombol leader-only (Task 4), preview = PNG cetak (Task 3), rasio ukuran (Task 2), margin penuh (Task 1), iterasi Simpan→Uji (Task 4 langkah 3), tanpa perubahan izin (Global Constraints + Task 5), bukti fisik tidak diklaim (Task 5).
- Step scan: tiap langkah test, implementasi, verifikasi, atau commit berdiri sendiri.
- Type consistency: `LabelSize` dari `kanbanLabelSize.ts` dipakai `kanbanLabelImage.ts`; `KanbanLabelData` tidak berubah; `spoolKanbanLabel(printerId, pngBase64)` tidak berubah.
- Review Focus: margin, clamp copies, admin, printer offline, payload sama — semuanya punya test.
- Proportion: rencana lebih panjang dari desain karena memuat test dan perintah persis, sesuai kebutuhan pelaksana baru.
