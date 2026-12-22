# Kanban Visual Layout Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Beri administrator kontrol posisi QR, ukuran QR, font, jarak huruf, dan jarak baris Kanban, dengan preview satu label yang sama dengan hasil cetak.

**Architecture:** Field global `labelLayout` disimpan di `AppSetting.printing` dan divalidasi backend. Renderer PNG menerima `labelLayout`; preview, uji cetak, dan spool produksi memanggil renderer itu. Mode A4 4-up menyusun empat salinan PNG label yang sama, bukan memakai media `a4_cell`.

**Tech Stack:** TypeScript, Express, Zod, Prisma, React, Node test runner (`tsx --test`).

**Spec:** `docs/superpowers/specs/2026-11-25-kanban-visual-layout-editor-design.md`

## Global Constraints

- TDD wajib: test gagal dulu, lalu implementasi, lalu verifikasi.
- Preview, uji cetak, dan spool produksi memakai renderer PNG yang sama.
- Preview menampilkan satu label dengan ukuran `labelSize`, walaupun `printMode = a4_4up`.
- `body POST /printing/spool` tetap `{ printerId, pngBase64 }`.
- Mode dan copies tetap dibaca backend dari `AppSetting`.
- Izin cetak tidak berubah: `operator_assy`, `operator_sub_assy`, `operator_both`, `leader`. `admin` dilarang cetak.
- Izin edit tata letak: `admin` dan `leader`.
- Jangan tulis schema `public`. Uji DB hanya `wpc_audit`.
- Jangan klaim ukuran kertas, jumlah lembar, atau QR terbaca tanpa bukti fisik.
- Printer thermal belum diputuskan. Uji cetak memakai EPSON L360.
- Branch tetap `wpc-p1-p3-audit-fixes`. Jangan push. Jangan merge.
- Instruksi ke user satu per satu.
- Perbaiki Critical/Important saja. Minor dicatat.

## Review Focus

- `labelLayout` lama/absen: `readPrintingSettings` harus mengisi default tanpa membuang `labelSize`, `copies`, `printMode`. Diuji Task 1.
- Nilai drag di luar batas: `qrX`, `qrY`, `qrSize` harus di-clamp sebelum masuk renderer. Diuji Task 2.
- `printMode = a4_4up` dengan `labelSize = 58x80`: preview tetap satu label `58x80`, cetak A4 tetap empat sel. Diuji Task 3 dan Task 4.
- Akun operator: editor tata letak tidak boleh tampil dan tidak boleh mengubah state. Diuji Task 5.
- Uji cetak sebelum Save: tidak boleh memakai `pending`. Diuji Task 5.

---

### Task 1: Skema `labelLayout` di backend

**Files:**
- Modify: `backend/src/lib/printingSettings.ts`
- Test: `backend/tests/printingSettings.test.ts`

**Interfaces:**
- Consumes: `readPrintingSettings(value: unknown)` yang ada.
- Produces: `defaultLabelLayout`, tipe `LabelLayout`, field `labelLayout` di `PrintingSettings`; `readPrintingSettings` menghasilkan objek dengan field itu.

- [ ] **Step 1: Tulis test gagal untuk settings lama dan baru**

Tambahkan di `backend/tests/printingSettings.test.ts`:

```ts
import { defaultLabelLayout, readPrintingSettings } from '../src/lib/printingSettings'

test('old printing settings get default label layout without losing saved values', () => {
  const result = readPrintingSettings({
    autoPrint: true,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
  })
  assert.deepEqual(result.labelLayout, defaultLabelLayout)
  assert.equal(result.labelSize, '60x80')
  assert.equal(result.copies, 2)
})

test('saved label layout is kept and clamped to allowed values', () => {
  const result = readPrintingSettings({
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
    labelLayout: {
      qrX: 500,
      qrY: 400,
      qrSize: 300,
      fontFamily: 'monospace',
      fontSize: 32,
      letterSpacing: 2,
      lineSpacing: 80,
    },
  })
  assert.equal(result.labelLayout.qrSize, 300)
  assert.equal(result.labelLayout.fontFamily, 'monospace')
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts`
Expected: FAIL karena `defaultLabelLayout` belum ada.

- [ ] **Step 3: Implementasi skema**

Di `backend/src/lib/printingSettings.ts`:
- Definisikan `labelLayoutSchema` dengan field dan batas dari spec.
- Beri `.default(defaultLabelLayout)` pada field `labelLayout` di `printingSettingsSchema`.
- Ekspor `defaultLabelLayout` dan tipe `LabelLayout`.
- Pertahankan `readPrintingSettings` tanpa mengubah fallback field lain.

- [ ] **Step 4: Jalankan test sampai lolos**

Run: `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/printingSettings.ts backend/tests/printingSettings.test.ts
git commit -m "feat: store kanban label layout settings"
```

---

### Task 2: Helper tata letak murni di frontend

**Files:**
- Create: `frontend/src/lib/kanbanLabelLayout.ts`
- Test: `frontend/tests/kanbanLabelLayout.test.ts`

**Interfaces:**
- Consumes: spec `labelLayout`.
- Produces: `LabelLayout`, `DEFAULT_LABEL_LAYOUT`, `clampLabelLayout(layout: LabelLayout, labelHeightPx: number): LabelLayout`, `dragToQrPosition(input: DragInput): { qrX: number; qrY: number }`, `fontPx(basePx: number, fontSize: number): number`. `DragInput` berisi `clientX`, `clientY`, `rectLeft`, `rectTop`, `rectWidth`, `rectHeight`, `qrSize`, `labelWidthPx`, `labelHeightPx`.

- [ ] **Step 1: Tulis test gagal**

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clampLabelLayout, DEFAULT_LABEL_LAYOUT, dragToQrPosition } from '../src/lib/kanbanLabelLayout'

test('clamps layout into label bounds', () => {
  const result = clampLabelLayout(
    { ...DEFAULT_LABEL_LAYOUT, qrX: 900, qrY: 2000, qrSize: 900, fontSize: 999 },
    1350,
  )
  assert.equal(result.qrX, 300)
  assert.equal(result.qrY, 750)
  assert.equal(result.qrSize, 600)
  assert.equal(result.fontSize, 64)
})

test('maps drag position from preview pixels to reference pixels', () => {
  const result = dragToQrPosition({
    clientX: 290,
    clientY: 240,
    rectLeft: 100,
    rectTop: 50,
    rectWidth: 900,
    rectHeight: 1350,
    qrSize: 380,
    labelWidthPx: 900,
    labelHeightPx: 1350,
  })
  assert.equal(result.qrX, 0)
  assert.equal(result.qrY, 0)
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelLayout.test.ts`
Expected: FAIL karena file helper belum ada.

- [ ] **Step 3: Implementasi helper**

Buat `frontend/src/lib/kanbanLabelLayout.ts` berisi:
- `LabelLayout` dan `DEFAULT_LABEL_LAYOUT` persis sesuai spec.
- `clampLabelLayout`: batasi `qrX` ke `0..900-qrSize`, `qrY` ke `0..labelHeightPx-qrSize`, `qrSize` ke `80..600`, `fontSize` ke `14..64`, `letterSpacing` ke `-2..12`, `lineSpacing` ke `30..140`.
- `dragToQrPosition`: ubah koordinat klik ke koordinat kanvas referensi, lalu kurangi setengah `qrSize` agar QR mengikuti kursor.
- `fontPx`: hasil kali `basePx * fontSize / 28`, dibulatkan dua angka desimal.

- [ ] **Step 4: Jalankan test sampai lolos**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelLayout.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/kanbanLabelLayout.ts frontend/tests/kanbanLabelLayout.test.ts
git commit -m "feat: add kanban label layout helpers"
```

---

### Task 3: Renderer memakai `labelLayout`

**Files:**
- Modify: `frontend/src/lib/settingsApi.ts`
- Modify: `frontend/src/lib/kanbanLabelImage.ts`
- Test: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `LabelLayout` dari Task 2, `labelImageSize` dari `kanbanLabelSize.ts`.
- Produces: `createKanbanLabelPng(data, qrCanvas, media, layout?)`, `createA4SheetPng(data, qrCanvas, labelSize, layout?)`. `PrintingSettings.labelLayout: LabelLayout`.

- [ ] **Step 1: Tulis test gagal**

Tambahkan di `frontend/tests/directPrint.test.ts`:

```ts
test('renderer applies editable label layout', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('layout: LabelLayout = DEFAULT_LABEL_LAYOUT'))
  assert.ok(source.includes('ctx.drawImage(qrCanvas, layout.qrX, layout.qrY, layout.qrSize, layout.qrSize)'))
  assert.ok(source.includes('letterSpacing'))
  assert.ok(source.includes('lineSpacing'))
  assert.ok(source.includes('fontPx('))
})

test('A4 sheet composes four copies of the saved label size', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('labelSize: LabelSize,'))
  assert.ok(source.includes('layout: LabelLayout = DEFAULT_LABEL_LAYOUT'))
  assert.ok(source.includes('createKanbanLabelPng(data, qrCanvas, labelSize, layout)'))
  assert.ok(!source.includes("createKanbanLabelPng(data, qrCanvas, 'a4_cell')"))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: FAIL pada test baru.

- [ ] **Step 3: Implementasi renderer**

Di `settingsApi.ts`: ekspor `LabelLayout`, tambahkan `labelLayout: LabelLayout` ke `PrintingSettings`.

Di `kanbanLabelImage.ts`:
- Terima `layout: LabelLayout = DEFAULT_LABEL_LAYOUT` pada `createKanbanLabelPng`.
- Ganti posisi dan ukuran QR hard-code dengan `layout.qrX`, `layout.qrY`, `layout.qrSize`.
- Ganti font hard-code dengan `fontPx(ratio, layout.fontSize)` dan `layout.fontFamily`.
- Terapkan `ctx.letterSpacing = \`${layout.letterSpacing}px\`` sebelum `fillText`.
- Ganti `y += 74` dengan `y += layout.lineSpacing`.
- Terima `labelSize: LabelSize` pada `createA4SheetPng`, panggil `createKanbanLabelPng(data, qrCanvas, labelSize, layout)`, lalu gambar PNG itu ke empat sel `900×1273`.

- [ ] **Step 4: Jalankan test dan typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/settingsApi.ts frontend/src/lib/kanbanLabelImage.ts frontend/tests/directPrint.test.ts
git commit -m "feat: render kanban from editable layout settings"
```

---

### Task 4: Preview satu label dan drag QR

**Files:**
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Test: `frontend/tests/kanbanLabelPreview.test.ts`

**Interfaces:**
- Consumes: `createKanbanLabelPng`, `LabelLayout`, `dragToQrPosition`, `clampLabelLayout`.
- Produces: `KanbanLabelPreview` dengan prop tambahan `layout?: LabelLayout`, `onQrDrag?: (x: number, y: number) => void`; media selalu berasal dari `labelSize`.

- [ ] **Step 1: Tulis test gagal**

Buat atau tambahkan di `frontend/tests/kanbanLabelPreview.test.ts`:

```ts
test('preview shows one label at the final label size, never an A4 cell', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes("'a4_cell'"))
  assert.ok(source.includes("media: LabelMedia = effectiveSize ?? '100x150'"))
  assert.ok(source.includes('physical.width}mm'))
  assert.ok(source.includes('onQrDrag'))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasi preview**

Di `KanbanLabelPreview.tsx`:
- Hapus `printMode` dari penentuan `media`. `media` selalu `effectiveSize ?? '100x150'`.
- Terima `layout` dan `onQrDrag`.
- Teruskan `layout` ke `createKanbanLabelPng(data, qrCanvas, media, layout)`.
- Tambahkan `onPointerDown`/`onPointerMove` pada wrapper gambar bila `onQrDrag` ada. Hitung posisi memakai `dragToQrPosition`, dengan lebar dan tinggi kanvas dari `labelImageSize(media)`.
- Ubah teks keterangan menjadi: preview satu label ukuran akhir; cetak uji masih A4 4-up bila mode A4.

- [ ] **Step 4: Jalankan test dan typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/KanbanLabelPreview.tsx frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: preview one editable kanban label"
```

---

### Task 5: Editor di halaman Printing dan spool produksi

**Files:**
- Modify: `frontend/src/pages/settings/PrintingPage.tsx`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Test: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `PrintingSettings.labelLayout`, `KanbanLabelPreview` props drag, `createA4SheetPng` baru.
- Produces: editor tata letak hanya untuk `admin`/`leader`; uji cetak memakai `settings`; produksi memakai `settings.labelLayout`.

- [ ] **Step 1: Tulis test gagal**

Tambahkan di `frontend/tests/directPrint.test.ts`:

```ts
test('layout editor is admin or leader only and saves through printing settings', () => {
  const source = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("hasRole('admin', 'leader')"))
  assert.ok(source.includes("updateSetting('labelLayout'"))
  assert.ok(source.includes('onQrDrag={handleQrDrag}'))
})

test('test print uses saved settings, production uses saved layout', () => {
  const settingsSource = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  const queueSource = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(settingsSource.includes('createA4SheetPng(kanbanLabelData, testQrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
  assert.ok(queueSource.includes('createA4SheetPng(labelData, qrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
  assert.ok(queueSource.includes('settings.labelLayout'))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasi editor**

Di `PrintingPage.tsx`:
- Tambahkan state dan `handleQrDrag` yang memakai `clampLabelLayout` dan `updateSetting('labelLayout', next)`.
- Tambahkan input untuk `fontSize`, `letterSpacing`, `lineSpacing`, `qrSize`; select untuk `fontFamily`.
- Tampilkan editor hanya bila `hasRole('admin', 'leader')`.
- Teruskan `layout={current?.labelLayout}` dan `onQrDrag` ke `KanbanLabelPreview`.
- Ubah `handleTestPrint` memakai `settings.labelSize` dan `settings.labelLayout`, bukan `pending`.

Di `ProductionQueuePage.tsx`:
- Teruskan `settings.labelLayout` ke `createKanbanLabelPng` dan `createA4SheetPng`.
- Jangan ubah body `spoolKanbanLabel(printer.id, pngBase64)`.

- [ ] **Step 4: Jalankan seluruh test, typecheck, build**

Run:

```bash
cd backend && npx --no-install tsx --test tests/*.test.ts && npm run typecheck
cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build
git diff --check
```

Expected: PASS, `git diff --check` bersih.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/settings/PrintingPage.tsx frontend/src/pages/production/ProductionQueuePage.tsx frontend/tests/directPrint.test.ts
git commit -m "feat: expose kanban layout editor and use it when spooling"
```

---

### Task 6: Verifikasi manual dan laporan

**Files:**
- Modify: `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md`

**Interfaces:**
- Consumes: hasil Task 1–5.
- Produces: laporan dengan kolom `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`.

- [ ] **Step 1: Restart server uji**

Run dengan env yang sama seperti sesi sebelumnya: backend `127.0.0.1:4100` memakai `DATABASE_URL` schema `wpc_audit`, frontend `127.0.0.1:5123` memakai `VITE_API_URL=http://127.0.0.1:4100/api`.

- [ ] **Step 2: Verifikasi UI satu instruksi per langkah**

Minta user, satu per satu:
1. Login sebagai `admin` atau `leader`, buka `Pengaturan > Printing`.
2. Geser QR di preview, ubah ukuran QR, font, ukuran font, jarak huruf, jarak baris.
3. Simpan, lalu muat ulang halaman dan pastikan nilai masih ada.
4. Login sebagai operator dan pastikan editor tidak tampil.
5. Klik uji cetak pada EPSON L360.

- [ ] **Step 3: Catat bukti fisik**

Tulis hasil aktual apa adanya. Jangan klaim ukuran kertas, jumlah lembar, atau QR terbaca tanpa bukti fisik dari user.

- [ ] **Step 4: Commit laporan**

```bash
git add docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md
git commit -m "docs: report kanban layout editor verification"
```

- [ ] **Step 5: Serahkan**

Jangan push. Jangan merge.
