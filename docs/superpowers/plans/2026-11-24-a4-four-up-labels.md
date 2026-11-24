# A4 Four-Up Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cetak default 4 kanban per lembar A4 dengan preview satu label berukuran fisik, plus mode thermal sebagai pengaturan.

**Architecture:** Satu renderer label dipakai semua jalur. Frontend merangkai 4 PNG label menjadi satu PNG A4 1800×2546; backend mencetak PNG itu sekali memakai bentuk A4 bawaan driver. Mode thermal mengirim satu PNG label dengan `PaperSize` sesuai `labelSize`. Backend selalu membaca mode dari `AppSetting`.

**Tech Stack:** React 18 + TypeScript, Vite, `qrcode.react`, Node `node:test`, Express + Zod, PowerShell `System.Drawing.Printing`, Playwright Core.

**Spec:** `docs/superpowers/specs/2026-11-24-a4-four-up-labels-design.md`

## Global Constraints

- A4 4 label adalah ujian sementara, bukan keputusan akhir media cetak. Mode thermal harus tetap bisa dipilih tanpa perubahan kode.
- TDD wajib: test gagal lebih dulu sebelum kode produksi.
- Izin cetak tetap `operator_assy`, `operator_sub_assy`, `operator_both`, `leader`. Admin tidak boleh mencetak.
- Body `POST /printing/spool` tetap `{ printerId, pngBase64 }`. Mode dan `copies` dibaca backend dari `AppSetting`.
- `copies` = jumlah lembar A4. Tidak dikonversi jadi jumlah label.
- A4 memakai bentuk driver `Kind=A4` (827×1169 hundredths-inch), cadangan custom hanya bila driver tak punya bentuk A4.
- Jangan menulis schema `public`. Uji DB hanya `wpc_audit`.
- Jangan klaim ukuran atau keterbacaan fisik PASS tanpa pengukuran dan pemindaian nyata.
- Branch tetap `wpc-p1-p3-audit-fixes`. Jangan push, jangan merge.
- Laporan akhir bahasa Indonesia dengan kolom `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`.
- Instruksi ke pengguna diberikan satu per satu.

## Review Focus

- Data lama tanpa `printMode`: harus tetap mempertahankan `labelSize=60x80`, `copies=2`, bukan jatuh ke semua default. Test ada di Task 1.
- Driver mengabaikan `PaperSize` custom: harus memakai bentuk A4 bawaan driver. Test ada di Task 1.
- PNG A4 melewati batas `express.json` 2 MB: ukuran payload harus diukur sebelum klaim. Pemeriksaan ada di Task 2 dan Task 6.
- Mode yang belum disimpan ikut tercetak: tidak boleh. Backend membaca `AppSetting`; verifikasi ada di Task 1 dan Task 6.
- `copies=2` di mode A4 salah diartikan 2 label: harus 2 lembar = 8 label. Test dan notifikasi ada di Task 1 dan Task 4.

---

### Task 1: Mode cetak dan kertas A4 di backend

**Files:**
- Modify: `backend/src/lib/printingSettings.ts`
- Modify: `backend/tests/printingSettings.test.ts`
- Modify: `backend/src/lib/printSpool.ts`
- Modify: `backend/tests/printSpool.test.ts`
- Modify: `backend/src/routes/printing.ts:45-50`

**Interfaces:**
- Consumes: `LabelSize`, `getPrintingSettings()`, `paperSizeFor(size: LabelSize)` yang sudah ada.
- Produces: `export type PrintMode = 'a4_4up' | 'thermal_single'`; `PrintingSettings.printMode` wajib pada hasil `readPrintingSettings`; `SpoolInput.printMode?: PrintMode` dengan default `thermal_single` untuk pemanggil unit lama. Route selalu mengirim `settings.printMode`.

- [ ] **Step 1: Tulis test yang gagal**

Di `backend/tests/printingSettings.test.ts`, tambah `printMode: 'a4_4up'` ke objek expected test lama, lalu tambah:

```ts
test('keeps saved values when printMode is absent', () => {
  assert.deepEqual(readPrintingSettings({
    autoPrint: false,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
  }), {
    autoPrint: false,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
  })
})
```

Di `backend/tests/printSpool.test.ts`, tambah:

```ts
test('uses the driver A4 form in four-up mode', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=', printMode: 'a4_4up' },
    async (_command, args) => { calls.push({ command: _command, args }) },
  )
  const script = calls[0].args[3]
  assert.ok(script.includes('PrinterSettings.PaperSizes'))
  assert.ok(script.includes('[System.Drawing.Printing.PaperKind]::A4'))
  assert.ok(script.includes('827, 1169'))
  assert.equal(script.includes("New-Object System.Drawing.Printing.PaperSize('WPC Label'"), false)
})

test('keeps the label paper size in thermal mode', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=', printMode: 'thermal_single', labelSize: '100x150' },
    async (_command, args) => { calls.push({ command: _command, args }) },
  )
  assert.ok(calls[0].args[3].includes("New-Object System.Drawing.Printing.PaperSize('WPC Label', 394, 591)"))
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd backend && npm test`
Expected: FAIL pada test baru dan pada expected lama yang belum punya `printMode`.

- [ ] **Step 3: Update schema dan tipe pengaturan**

Di `backend/src/lib/printingSettings.ts`:
- ekspor `PrintMode`;
- tambah `printMode: z.enum(['a4_4up', 'thermal_single']).default('a4_4up')` ke schema;
- tambah `printMode: 'a4_4up' as const` ke default.

Jangan ubah `paperSizeFor` dan jangan ubah endpoint.

- [ ] **Step 4: Update skrip spool**

Di `backend/src/lib/printSpool.ts`:
- impor `PrintMode`;
- tambah `printMode?: PrintMode` ke `SpoolInput`;
- pilih skrip: saat `printMode === 'a4_4up'`, cari bentuk dari `$doc.PrinterSettings.PaperSizes` dengan `[System.Drawing.Printing.PaperKind]::A4`, tetapkan ke `$doc.DefaultPageSettings.PaperSize`, dengan cadangan `New-Object System.Drawing.Printing.PaperSize('WPC A4', 827, 1169)` bila tidak ada; selain itu pakai `paperSizeFor(labelSize)` seperti sekarang;
- pertahankan margin nol, `DrawImage(..., $e.PageBounds)`, `Copies`, dan clamp 1..10 apa adanya;
- default `printMode` di fungsi hanya `thermal_single`.

Di `backend/src/routes/printing.ts`, teruskan `printMode: settings.printMode` ke `spoolPngToPrinter`. Jangan ubah `spoolSchema`.

- [ ] **Step 5: Jalankan seluruh test backend**

Run: `cd backend && npm test && npm run typecheck`
Expected: PASS, termasuk test lama clamp, paper size thermal, dan izin cetak.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/printingSettings.ts backend/tests/printingSettings.test.ts backend/src/lib/printSpool.ts backend/tests/printSpool.test.ts backend/src/routes/printing.ts
git commit -m "feat: add print mode and A4 driver paper"
```

### Task 2: Media label dan perangkai lembar A4

**Files:**
- Modify: `frontend/src/lib/kanbanLabelSize.ts`
- Modify: `frontend/tests/kanbanLabelSize.test.ts`
- Modify: `frontend/src/lib/kanbanLabelImage.ts`
- Create: `frontend/tests/a4Sheet.test.ts`

**Interfaces:**
- Consumes: `PrintingSettings['labelSize']`.
- Produces: `export type LabelMedia = LabelSize | 'a4_cell'`; `LABEL_IMAGE_SIZES: Record<LabelMedia, { width: number; height: number }>`; `LABEL_PHYSICAL_MM: Record<LabelMedia, { width: number; height: number }>`; `labelImageSize(media: LabelMedia)`; `createKanbanLabelPng(data, qrCanvas, media?: LabelMedia)`; `createA4SheetPng(data, qrCanvas): Promise<string>`.

- [ ] **Step 1: Tulis test yang gagal**

Di `frontend/tests/kanbanLabelSize.test.ts`, perluas expected `LABEL_IMAGE_SIZES` dengan `'a4_cell': { width: 900, height: 1273 }` dan tambah:

```ts
test('A4 cell has its physical size in millimetres', () => {
  assert.deepEqual(LABEL_PHYSICAL_MM['a4_cell'], { width: 105, height: 148.5 })
  assert.deepEqual(LABEL_PHYSICAL_MM['100x150'], { width: 100, height: 150 })
})
```

Buat `frontend/tests/a4Sheet.test.ts`:

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
  'utf8',
)

test('A4 sheet holds four identical labels', () => {
  assert.ok(source.includes('export async function createA4SheetPng('))
  assert.ok(source.includes("createKanbanLabelPng(data, qrCanvas, 'a4_cell')"))
  assert.ok(source.includes('canvas.width = 1800'))
  assert.ok(source.includes('canvas.height = 2546'))
  for (const coords of ['0, 0, 900, 1273', '900, 0, 900, 1273', '0, 1273, 900, 1273', '900, 1273, 900, 1273']) {
    assert.ok(source.includes(`ctx.drawImage(labelImage, ${coords})`), coords)
  }
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelSize.test.ts tests/a4Sheet.test.ts`
Expected: FAIL karena `a4_cell`, `LABEL_PHYSICAL_MM`, dan `createA4SheetPng` belum ada.

- [ ] **Step 3: Tambah media A4**

Di `frontend/src/lib/kanbanLabelSize.ts`, ekspor `LabelMedia`, tambah entri `'a4_cell'` pada `LABEL_IMAGE_SIZES`, tambah `LABEL_PHYSICAL_MM` berisi ukuran mm untuk keempat media, dan ubah parameter `labelImageSize` menjadi `LabelMedia`. Pertahankan nilai `100x150`, `80x100`, `60x80` apa adanya.

- [ ] **Step 4: Tambah perangkai lembar**

Di `frontend/src/lib/kanbanLabelImage.ts`, ubah parameter ketiga `createKanbanLabelPng` menjadi `media: LabelMedia = '100x150'`. Tambah `createA4SheetPng`: panggil `createKanbanLabelPng(data, qrCanvas, 'a4_cell')` sekali, muat base64 sebagai `Image`, buat kanvas 1800×2546, gambar gambar itu di empat koordinat sesuai test, kembalikan base64 PNG tanpa prefiks `data:`. Isi label tidak boleh dibuat ulang.

- [ ] **Step 5: Jalankan test frontend yang terpilih**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelSize.test.ts tests/a4Sheet.test.ts tests/directPrint.test.ts`
Expected: PASS; test lama `directPrint` tetap lolos karena parameter bersifat opsional.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/kanbanLabelSize.ts frontend/tests/kanbanLabelSize.test.ts frontend/src/lib/kanbanLabelImage.ts frontend/tests/a4Sheet.test.ts
git commit -m "feat: compose four labels onto an A4 sheet"
```

### Task 3: Preview satu label berukuran fisik

**Files:**
- Modify: `frontend/src/lib/settingsApi.ts`
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Modify: `frontend/src/styles/pages.css`
- Modify: `frontend/tests/kanbanLabelPreview.test.ts`

**Interfaces:**
- Consumes: `createKanbanLabelPng`, `LABEL_PHYSICAL_MM`, `LabelMedia` dari Task 2; `getPrintingSettings()`.
- Produces: `export type PrintMode = 'a4_4up' | 'thermal_single'` di `settingsApi.ts`; `PrintingSettings.printMode: PrintMode`; `KanbanLabelPreview({ data, labelSize?, printMode? })` menampilkan satu label dengan `style` lebar dan tinggi dalam `mm`.

- [ ] **Step 1: Tulis test yang gagal**

Di `frontend/tests/kanbanLabelPreview.test.ts`, tambah:

```ts
test('preview shows one physical-size label for the active mode', () => {
  const preview = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  const css = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  )
  assert.ok(preview.includes('printMode?: PrintMode'))
  assert.ok(preview.includes("'a4_4up' ? 'a4_cell'"))
  assert.ok(preview.includes('LABEL_PHYSICAL_MM[media]'))
  assert.ok(preview.includes('width: `${physical.width}mm`'))
  assert.ok(preview.includes('height: `${physical.height}mm`'))
  const imageBlock = css.match(/\.kanban-label-preview__image\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(!/width:\s*100%/.test(imageBlock))
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts`
Expected: FAIL.

- [ ] **Step 3: Tambah tipe mode**

Di `frontend/src/lib/settingsApi.ts`, ekspor `PrintMode` dan tambah `printMode: PrintMode` ke `PrintingSettings`. Tidak mengubah fungsi API.

- [ ] **Step 4: Update preview**

Di `frontend/src/components/ui/KanbanLabelPreview.tsx`:
- terima prop opsional `printMode`;
- hitung `media: LabelMedia` dari `printMode ?? settings?.printMode`, yaitu `'a4_cell'` untuk `a4_4up`, jika tidak `labelSize ?? settings?.labelSize ?? '100x150'`;
- panggil `createKanbanLabelPng(data, qrCanvas, media)`;
- ambil `physical = LABEL_PHYSICAL_MM[media]` dan pasang pada `<img>` sebagai `style={{ width: `${physical.width}mm`, height: `${physical.height}mm` }}`;
- sertakan `media` pada dependency effect;
- tambah keterangan singkat "1 dari 4 label per lembar A4" saat mode A4.

Di `frontend/src/styles/pages.css`, hapus deklarasi `width: 100%` dari blok `.kanban-label-preview__image`; biarkan `display: block` dan `height: auto` diganti gaya inline.

- [ ] **Step 5: Jalankan test preview dan typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts && npm run typecheck`
Expected: PASS keduanya.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/settingsApi.ts frontend/src/components/ui/KanbanLabelPreview.tsx frontend/src/styles/pages.css frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: preview one physical-size label"
```

### Task 4: Mode cetak dan uji cetak di Settings

**Files:**
- Modify: `frontend/src/pages/settings/PrintingPage.tsx`
- Modify: `frontend/tests/testPrint.test.ts`

**Interfaces:**
- Consumes: `createA4SheetPng`, `createKanbanLabelPng`, `spoolKanbanLabel`, `settings.printMode`, `settings.copies`.
- Produces: select `#print-mode`; `handleTestPrint(printer)` mengirim PNG lembar saat `a4_4up` dan PNG satu label saat `thermal_single`.

- [ ] **Step 1: Tulis test yang gagal**

Tambah di `frontend/tests/testPrint.test.ts`:

```ts
test('settings exposes the print mode select', () => {
  assert.ok(source.includes('id="print-mode"'))
  assert.ok(source.includes("value=\"a4_4up\">A4 · 4 label per lembar"))
  assert.ok(source.includes("value=\"thermal_single\">Thermal · 1 label"))
  assert.ok(source.includes("current?.printMode ?? 'a4_4up'"))
})

test('test print uses the saved mode and saved sheet count', () => {
  assert.ok(source.includes('settings.printMode === \'a4_4up\''))
  assert.ok(source.includes('createA4SheetPng(kanbanLabelData'))
  assert.ok(source.includes('4 label per lembar'))
  assert.ok(source.includes('settings.copies'))
  assert.ok(source.includes('spoolKanbanLabel(printer.id'))
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/testPrint.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasi UI dan handler**

Di `frontend/src/pages/settings/PrintingPage.tsx`:
- impor `createA4SheetPng`;
- tambah `Field` dan `select` dengan `id="print-mode"`, dua opsi persis seperti test, nilai `current?.printMode ?? 'a4_4up'`, dan `updateSetting('printMode', ...)`;
- di `handleTestPrint`, pilih `createA4SheetPng(kanbanLabelData, canvas)` saat `settings.printMode === 'a4_4up'`, jika tidak `createKanbanLabelPng(..., settings.labelSize)`;
- notifikasi A4 menyebut "A4 · 4 label per lembar" dan `settings.copies` lembar; notifikasi thermal tetap memakai `sizeLabel[settings.labelSize]`;
- jangan mengubah daftar peran atau endpoint.

- [ ] **Step 4: Jalankan test frontend lengkap**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts`
Expected: PASS semua test lama dan baru.

- [ ] **Step 5: Commit**

```bash
git add frontend/tests/testPrint.test.ts frontend/src/pages/settings/PrintingPage.tsx
git commit -m "feat: add A4 print mode to settings and test print"
```

### Task 5: Spool produksi mengikuti mode tersimpan

**Files:**
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Modify: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `getPrintingSettings()` dari Task 1 dan `createA4SheetPng` dari Task 2.
- Produces: `handleSpool` mengirim PNG lembar A4 bila `settings.printMode === 'a4_4up'`.

- [ ] **Step 1: Tulis test yang gagal**

Tambah di `frontend/tests/directPrint.test.ts`:

```ts
test('production spool follows the saved print mode', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('settings.printMode === \'a4_4up\''))
  assert.ok(source.includes('createA4SheetPng(labelData, qrCanvasRef.current)'))
  assert.ok(source.includes('createKanbanLabelPng(labelData, qrCanvasRef.current, settings.labelSize)'))
})
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update handler produksi**

Di `frontend/src/pages/production/ProductionQueuePage.tsx`, impor `createA4SheetPng`, lalu di `handleSpool` pilih PNG sesuai `settings.printMode` dengan argumen persis seperti test. Jangan mengubah pesan sukses atau alur simpan kanban.

- [ ] **Step 4: Jalankan test dan typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build`
Expected: PASS; build EXIT 0.

- [ ] **Step 5: Commit**

```bash
git add frontend/tests/directPrint.test.ts frontend/src/pages/production/ProductionQueuePage.tsx
git commit -m "feat: make production spool follow print mode"
```

### Task 6: Verifikasi penuh, uji langsung, dan laporan

**Files:**
- Modify: `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md`
- Modify: `.superpowers/sdd/2026-11-23-printer-registration-and-label-size/progress.md`

**Interfaces:**
- Consumes: seluruh perubahan Task 1–5.

- [ ] **Step 1: Verifikasi otomatis penuh**

```bash
cd backend && npm test && npm run typecheck && npm run build
cd ../frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build
```

Expected: semua PASS. Catat jumlah test ke laporan.

- [ ] **Step 2: Pastikan server worktree hidup**

Port `4100` backend dan `5273` frontend. `DATABASE_URL=postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit`. Login `leader` harus berhasil.

- [ ] **Step 3: Simpan mode A4 dan ukur payload**

Login `leader` di browser, buka `/settings/printing`, pilih `A4 · 4 label per lembar`, biarkan `copies=2`, klik Simpan dan konfirmasi. Pasang listener Playwright pada request `/printing/spool` untuk mencatat `postData()?.length`. Klik Uji cetak pada `RICOH MP C4504`. Expected: HTTP 200, payload di bawah 2 MB, notifikasi menyebut A4 dan 2 lembar.

- [ ] **Step 4: Periksa event cetak dan preview**

Ambil `Get-WinEvent` ID 307 setelah klik. Expected: dokumen baru tercetak di `RICOH MP C4504`. Screenshot halaman Settings bernomor `16`. Periksa PNG preview memiliki lebar/tinggi CSS `105mm` × `148.5mm` dan `naturalWidth/naturalHeight = 900 × 1273`.

- [ ] **Step 5: Uji mode thermal dan penolakan**

Simpan `Thermal · 1 label`, `labelSize=60x80`, uji cetak; lalu kembalikan ke A4. Cek notifikasi menyebut `60 × 80 mm`. Ulangi penolakan admin 403 dan printer offline 400 seperti sebelumnya.

- [ ] **Step 6: Tulis laporan**

Tambah bagian baru dengan tabel kolom `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`. Cantumkan verifikasi otomatis, ukuran payload, event 307, geometri preview, dan penolakan. Tandai pengukuran kertas fisik, hitungan 4 label per lembar, dan pemindaian QR sebagai `BLOCKED` sampai pengguna melaporkan.

- [ ] **Step 7: Update ledger dan commit**

Tambah keputusan ke `.superpowers/sdd/2026-11-23-printer-registration-and-label-size/progress.md`, commit laporan dan screenshot. Jangan push, jangan merge.

## Self-Review

- Spec coverage: mode cetak (Task 1, 4, 5), A4 4 label (Task 2, 4, 5, 6), A4 dari driver (Task 1), preview satu label mm (Task 3), `copies` sebagai lembar (Task 1, 4, 6), izin tidak berubah (Global Constraints + Task 6), bukti fisik tidak diklaim (Task 6).
- Step scan: tiap langkah berdiri sendiri dan punya hasil yang bisa dicek.
- Type consistency: `PrintMode` didefinisikan di backend Task 1 dan frontend Task 3; `LabelMedia` dipakai Task 2–3; `createA4SheetPng(data, qrCanvas)` dipakai Task 4–5.
- Review Focus: data lama, driver custom paper, payload 2 MB, mode belum disimpan, dan arti `copies` punya test atau pemeriksaan.
- Proportion: rencana lebih panjang dari desain karena memuat test dan perintah persis untuk pelaksana baru.
