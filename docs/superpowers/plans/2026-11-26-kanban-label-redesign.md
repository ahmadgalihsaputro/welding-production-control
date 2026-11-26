# Kanban Label Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ganti isi dan bentuk kanban menjadi logo kiri, QR kecil kanan, dan grid keterangan operator/jam/line/item/quantity/store location/shift.

**Architecture:** `labelLayout` defaults move to the new positions. The shared PNG renderer draws the new header and grid. Preview CSS scales one label to `280px` max with no paper area. Data wiring supplies `printedAt` and operator name.

**Tech Stack:** TypeScript, React, Node test runner (`tsx --test`), canvas 2D.

**Spec:** `docs/superpowers/specs/2026-11-26-kanban-label-redesign.md`

## Global Constraints

- TDD wajib: test gagal dulu, lalu implementasi, lalu verifikasi.
- Preview, uji cetak, dan spool produksi memakai renderer PNG yang sama.
- Preview menampilkan satu label, tanpa kertas A4 atau area putih kosong.
- Ukuran label tidak berubah.
- `body POST /printing/spool` tetap `{ printerId, pngBase64 }`.
- Izin cetak tidak berubah. `admin` dilarang cetak.
- Jangan push. Jangan merge. Branch tetap `wpc-p1-p3-audit-fixes`.
- Jangan klaim ukuran kertas, jumlah lembar, atau QR terbaca tanpa bukti fisik.
- Printer thermal belum diputuskan.

## Review Focus

- QR default baru: `qrX 640`, `qrY 60`, `qrSize 200`. Diuji Task 1.
- Jam kosong atau tidak valid: tampil `--:--`, bukan `Invalid Date`. Diuji Task 2.
- Label lama dengan `labelLayout` tersimpan: tampilan ikut nilai tersimpan, bukan default baru. Diuji Task 1 dan Task 2.
- Preview `printMode = a4_4up`: tetap satu label, bukan sel A4. Diuji Task 3.
- Operator produksi memakai nama yang mencetak, bukan line. Diuji Task 3.

---

### Task 1: Default tata letak baru

**Files:**
- Modify: `backend/src/lib/printingSettings.ts`
- Modify: `backend/tests/printingSettings.test.ts`
- Modify: `frontend/src/lib/kanbanLabelLayout.ts`
- Test: `frontend/tests/kanbanLabelLayout.test.ts`

**Interfaces:**
- Produces: `defaultLabelLayout` dan `DEFAULT_LABEL_LAYOUT` dengan `qrX: 640`, `qrY: 60`, `qrSize: 200`; nilai lain tetap.

- [ ] **Step 1: Tulis test gagal**

Di `backend/tests/printingSettings.test.ts`, ubah assertion default dari `480` menjadi `640`. Tambahkan:

```ts
assert.deepEqual(defaultLabelLayout, {
  qrX: 640,
  qrY: 60,
  qrSize: 200,
  fontFamily: 'sans-serif',
  fontSize: 28,
  letterSpacing: 0,
  lineSpacing: 74,
})
```

Di `frontend/tests/kanbanLabelLayout.test.ts`, tambahkan:

```ts
test('new default places a small QR on the right', () => {
  assert.equal(DEFAULT_LABEL_LAYOUT.qrX, 640)
  assert.equal(DEFAULT_LABEL_LAYOUT.qrY, 60)
  assert.equal(DEFAULT_LABEL_LAYOUT.qrSize, 200)
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts`
Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelLayout.test.ts`
Expected: FAIL pada nilai default lama.

- [ ] **Step 3: Implementasi default baru**

Ubah `defaultLabelLayout` di backend dan `DEFAULT_LABEL_LAYOUT` di frontend. Jangan ubah batas clamp.

- [ ] **Step 4: Jalankan test sampai lolos**

Run kedua perintah Step 2. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/printingSettings.ts backend/tests/printingSettings.test.ts frontend/src/lib/kanbanLabelLayout.ts frontend/tests/kanbanLabelLayout.test.ts
git commit -m "feat: move kanban defaults to the new label design"
```

---

### Task 2: Renderer bentuk baru

**Files:**
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Modify: `frontend/src/lib/kanbanLabelImage.ts`
- Test: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `LabelLayout`, `DEFAULT_LABEL_LAYOUT`, `fontPx`.
- Produces: `KanbanLabelData.printedAt?: string`; renderer menampilkan logo kiri, `WPC`, QR kanan, grid 6 field, dan jam tengah bawah.

- [ ] **Step 1: Tulis test gagal**

Ganti assertion lama di `frontend/tests/directPrint.test.ts` yang mengharuskan logo di kanan dan field lama. Tambahkan:

```ts
test('label draws the new header and detail grid', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('ctx.drawImage(logo, 48, 48, 150, 75)'))
  assert.ok(source.includes("ctx.fillText('WPC'"))
  assert.ok(source.includes('ctx.drawImage(qrCanvas, layout.qrX, layout.qrY, layout.qrSize, layout.qrSize)'))
  for (const label of ['OPERATOR', 'SHIFT', 'LINE', 'ITEM', 'QUANTITY', 'STORE LOC']) {
    assert.ok(source.includes(label), `missing ${label}`)
  }
  assert.ok(source.includes('data.printedAt'))
  assert.ok(source.includes("'--:--'"))
  assert.ok(!source.includes('Next Process'))
  assert.ok(!source.includes('Status'))
})

test('label data accepts a printed time', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('printedAt?: string'))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: FAIL pada test baru.

- [ ] **Step 3: Implementasi renderer**

Di `KanbanLabelPreview.tsx`, tambahkan `printedAt?: string` ke `KanbanLabelData`.

Di `kanbanLabelImage.ts`:
- Logo di `(48,48,150,75)`.
- `WPC` bold 44, tengah blok logo, baseline `160`.
- QR dari `layout.qrX`, `layout.qrY`, `layout.qrSize`.
- Grid detail mulai `y=320`: kolom kiri `x=60`, kolom kanan `x=480`; label font `fontPx(20, layout.fontSize)`, nilai bold `fontPx(30, layout.fontSize)`; baris memakai `layout.lineSpacing`.
- Field: `OPERATOR`, `SHIFT`, `LINE`, `ITEM`, `QUANTITY`, `STORE LOC`.
- Operator fallback `data.operator?.trim() ? data.operator : '—'`.
- Jam: format `HH:mm` dari `printedAt`; kosong/tidak valid `--:--`; gambar tengah kanvas baseline `830`, font `fontPx(28, layout.fontSize)`.
- Hapus semua teks field lama.

- [ ] **Step 4: Jalankan test sampai lolos**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/KanbanLabelPreview.tsx frontend/src/lib/kanbanLabelImage.ts frontend/tests/directPrint.test.ts
git commit -m "feat: redesign kanban label content"
```

---

### Task 3: Preview ringkas dan data operator/jam

**Files:**
- Modify: `frontend/src/components/ui/KanbanLabelPreview.tsx`
- Modify: `frontend/src/styles/pages.css`
- Modify: `frontend/src/pages/settings/PrintingPage.tsx`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Test: `frontend/tests/kanbanLabelPreview.test.ts`
- Test: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `printedAt` dari Task 2; `user` dari `useAuth`.
- Produces: preview satu label `max-width: 280px`; `PrintingPage` mengisi operator user login dan waktu sekarang; `ProductionQueuePage` mengisi `printedAt: printedBox.completedAt`.

- [ ] **Step 1: Tulis test gagal**

Tambahkan di `frontend/tests/kanbanLabelPreview.test.ts`:

```ts
test('preview scales one label to screen size without paper padding', () => {
  const source = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('max-width: 280px'))
  const component = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(component.includes('kanban-label-preview__image'))
})

test('settings preview fills the logged-in operator and current time', () => {
  const source = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('operator: user?.name'))
  assert.ok(source.includes('printedAt: new Date().toISOString()'))
})

test('production preview uses the completion time that will print', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('printedAt: printedBox.completedAt'))
})
```

- [ ] **Step 2: Jalankan test sampai gagal**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelPreview.test.ts`
Expected: FAIL pada test baru.

- [ ] **Step 3: Implementasi preview dan wiring**

CSS di `pages.css`:
- `.kanban-label-preview`: `display: inline-flex`, `flex-direction: column`, `gap: 8px`, `padding: 0`, `border: 0`, `background: transparent`, `width: fit-content`, `max-width: 100%`.
- `.kanban-label-preview__image`: `width: auto`, `max-width: 280px`, `max-height: 380px`, `height: auto`, `border: 1px solid #d5dce5`.

`PrintingPage.tsx`: ambil `user` dari `useAuth`; isi `operator: user?.name ?? ''`, `printedAt: new Date().toISOString()`.

`ProductionQueuePage.tsx`: isi `printedAt: printedBox.completedAt`.

- [ ] **Step 4: Jalankan verifikasi penuh**

```bash
cd backend && npx --no-install tsx --test tests/*.test.ts && npm run typecheck
cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build
git diff --check
```

Expected: PASS, `git diff --check` bersih.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/KanbanLabelPreview.tsx frontend/src/styles/pages.css frontend/src/pages/settings/PrintingPage.tsx frontend/src/pages/production/ProductionQueuePage.tsx frontend/tests/kanbanLabelPreview.test.ts
git commit -m "feat: compact kanban preview with operator and print time"
```
