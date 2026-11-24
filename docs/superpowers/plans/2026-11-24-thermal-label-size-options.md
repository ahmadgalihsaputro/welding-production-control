# Thermal Label Size Options Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let leaders pick thermal label width and length with two dropdowns, and make preview, test print, and production spool use the picked size.

**Architecture:** Keep the existing single `labelSize` string as `${width}x${height}`. Backend validates it against a Cartesian allowed set and computes driver paper size from millimetres. Frontend derives PNG and physical dimensions from the same string, scales label content when the canvas is short, and composes the string from two selects.

**Tech Stack:** TypeScript, Node test runner, Zod, React, Vite, canvas, PowerShell/System.Drawing spooler.

**Spec:** `docs/superpowers/specs/2026-11-24-thermal-label-size-options-design.md`

## Global Constraints

- Standard width options: `58`, `80`, `100`, `110` mm.
- Standard length options: `80`, `100`, `130`, `140` mm.
- Backend allowed set: Cartesian product of widths `58/60/80/100/110` and lengths `80/100/130/140/150`.
- Legacy values `100x150`, `80x100`, `60x80` must remain valid.
- Store one `labelSize` string. No Prisma schema or migration changes.
- PNG cell width stays `900` px; height is `round(900 * heightMm / widthMm)`.
- `a4_cell` stays `900×1273` px and `105×148.5` mm.
- Keep `SAFE_TOP_PX = 160` for the Epson top-margin fix.
- Keep body `POST /printing/spool` as `{ printerId, pngBase64 }`.
- TDD: every production change has a test that failed first.
- No push, no merge, no writes to schema `public`.

## Review Focus

- Saved legacy `60x80` must still display and survive first Save — Task 4 UI test plus browser probe.
- Invalid size such as `57x80` or `58x70` must not be accepted — Task 1 validator test.
- Short canvas `110x80` must not clip label content; scaled content must stay centered — Task 3 scale test plus browser pixel-bounds probe.
- A4 four-up output must stay identical after adding new sizes — Task 2 and Task 3 existing A4 assertions.
- Driver paper size for new sizes must be computed in hundredths of an inch — Task 1 `paperSizeFor` test.

---

### Task 1: Backend size validation and paper size

**Files:**
- Modify: `backend/src/lib/printingSettings.ts`
- Modify: `backend/src/lib/printSpool.ts`
- Modify: `backend/tests/printingSettings.test.ts`
- Modify: `backend/tests/printSpool.test.ts`

**Interfaces:**
- Consumes: current `printingSettingsSchema`, `readPrintingSettings`, `paperSizeFor`.
- Produces: `LabelSize` union covering the Cartesian allowed set; `ALLOWED_LABEL_WIDTHS_MM = [58,60,80,100,110] as const`; `ALLOWED_LABEL_HEIGHTS_MM = [80,100,130,140,150] as const`; `ALLOWED_LABEL_SIZES` as the Cartesian string tuple; `paperSizeFor(size: LabelSize): { width: number; height: number }` computed by parsing millimetres.

- [ ] **Step 1: Write the failing validator test**

In `backend/tests/printingSettings.test.ts`, add a test named `accepts thermal size components and rejects out-of-range values`. Assert `readPrintingSettings({ ...defaults, labelSize })` keeps `labelSize` for `58x80`, `100x130`, `110x140`, `60x100`, `100x150`, `80x100`, `60x80`; assert it falls back to `100x150` for `57x80`, `58x70`, `120x140`.

- [ ] **Step 2: Run the validator test**

Run: `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts`
Expected: FAIL because the new sizes are not in the enum.

- [ ] **Step 3: Implement backend validation**

In `backend/src/lib/printingSettings.ts`, export the three constants from Interfaces. Build `ALLOWED_LABEL_SIZES` as a readonly tuple of `` `${width}x${height}` `` strings over the two arrays. Define `LabelSize = (typeof ALLOWED_LABEL_SIZES)[number]`. Replace the `labelSize` enum with `z.enum(ALLOWED_LABEL_SIZES)`. Keep `printMode` default `.default('a4_4up')` unchanged.

- [ ] **Step 4: Write the failing paper-size test**

In `backend/tests/printSpool.test.ts`, add a test named `maps thermal sizes from millimetres to hundredths of an inch`. Assert `paperSizeFor('58x80')` is `{ width: 228, height: 315 }`, `paperSizeFor('100x130')` is `{ width: 394, height: 512 }`, `paperSizeFor('110x140')` is `{ width: 433, height: 551 }`, and existing legacy assertions remain.

- [ ] **Step 5: Run the paper-size test**

Run: `cd backend && npx --no-install tsx --test tests/printSpool.test.ts`
Expected: FAIL because the static map has no new sizes.

- [ ] **Step 6: Implement computed paper size**

In `backend/src/lib/printSpool.ts`, replace `paperSizes` with a parser that splits `size` on `x`, converts both parts to numbers, and returns `Math.round(mm / 25.4 * 100)` for each side. Keep function name `paperSizeFor` and its type unchanged.

- [ ] **Step 7: Verify backend**

Run: `cd backend && npm test && npm run typecheck && npm run build`
Expected: all tests pass, typecheck EXIT 0, build EXIT 0.

- [ ] **Step 8: Commit**

`git commit -m "feat: validate thermal paper sizes in backend"`

---

### Task 2: Frontend size derivation

**Files:**
- Modify: `frontend/src/lib/settingsApi.ts`
- Modify: `frontend/src/lib/kanbanLabelSize.ts`
- Modify: `frontend/tests/kanbanLabelSize.test.ts`

**Interfaces:**
- Consumes: backend `LabelSize` values from Task 1.
- Produces: `LabelSize` union in `settingsApi.ts`; `LABEL_WIDTH_OPTIONS = [58,80,100,110] as const`; `LABEL_HEIGHT_OPTIONS = [80,100,130,140] as const`; `parseLabelSize(size: LabelSize): { width: number; height: number }`; existing `LABEL_IMAGE_SIZES`, `LABEL_PHYSICAL_MM`, and `labelImageSize` continue with the same signatures.

- [ ] **Step 1: Write the failing helper test**

In `frontend/tests/kanbanLabelSize.test.ts`, add a test named `derives thermal image and physical size from label string`. Assert `labelImageSize('58x80')` is `{ width: 900, height: 1241 }`, `labelImageSize('100x130')` is `{ width: 900, height: 1170 }`, `labelImageSize('110x140')` is `{ width: 900, height: 1145 }`, `LABEL_PHYSICAL_MM['58x80']` is `{ width: 58, height: 80 }`, and `LABEL_PHYSICAL_MM['a4_cell']` stays `{ width: 105, height: 148.5 }`.

- [ ] **Step 2: Run the helper test**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelSize.test.ts`
Expected: FAIL because the new keys are missing.

- [ ] **Step 3: Implement frontend types and helpers**

In `frontend/src/lib/settingsApi.ts`, export the two option arrays, define `LabelSize` as the union of all Cartesian values from Task 1, and set `PrintingSettings.labelSize: LabelSize`. In `frontend/src/lib/kanbanLabelSize.ts`, add `parseLabelSize`, build `LABEL_IMAGE_SIZES` and `LABEL_PHYSICAL_MM` from the allowed string set plus `a4_cell`, and keep `labelImageSize` returning the map value.

- [ ] **Step 4: Verify frontend helper and typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/kanbanLabelSize.test.ts && npm run typecheck`
Expected: helper test passes and typecheck EXIT 0. Full suite runs in Task 4.

- [ ] **Step 5: Commit**

`git commit -m "feat: derive thermal label dimensions from size string"`

---

### Task 3: Scale label content for short canvases

**Files:**
- Modify: `frontend/src/lib/kanbanLabelImage.ts`
- Modify: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `labelImageSize(media)` from Task 2, existing `SAFE_TOP_PX = 160`.
- Produces: `BOTTOM_SAFE_PX = 40`, `CONTENT_BOTTOM_PX = 830`, and a scale factor applied after the safe-top translate.

- [ ] **Step 1: Write the failing scale test**

In `frontend/tests/directPrint.test.ts`, add a test named `scales label content when paper is short`. Assert source contains `const BOTTOM_SAFE_PX = 40`, `const CONTENT_BOTTOM_PX = 830`, `Math.min(1,`, and `ctx.scale(scale, scale)`.

- [ ] **Step 2: Run the scale test**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: FAIL because the constants do not exist.

- [ ] **Step 3: Implement scaling**

In `frontend/src/lib/kanbanLabelImage.ts`, add the two constants. Compute `scale = Math.min(1, (HEIGHT - SAFE_TOP_PX - BOTTOM_SAFE_PX) / CONTENT_BOTTOM_PX)` before drawing content. After `ctx.translate(0, SAFE_TOP_PX)`, call `ctx.scale(scale, scale)`. Do not change `createA4SheetPng` or the white background fill.

- [ ] **Step 4: Verify selected test**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat: scale label content to fit short thermal paper"`

---

### Task 4: Two dropdowns in Settings

**Files:**
- Modify: `frontend/src/pages/settings/PrintingPage.tsx`
- Modify: `frontend/tests/testPrint.test.ts`

**Interfaces:**
- Consumes: `LABEL_WIDTH_OPTIONS`, `LABEL_HEIGHT_OPTIONS`, `PrintingSettings.labelSize` from Task 2.
- Produces: two selects `#print-width` and `#print-height` that compose one `labelSize` string; thermal notice text `${width} × ${height} mm`.

- [ ] **Step 1: Write the failing UI test**

In `frontend/tests/testPrint.test.ts`, replace the old `sizeLabel[settings.labelSize]` assertion with assertions that source contains `id="print-width"`, `id="print-height"`, `LABEL_WIDTH_OPTIONS`, `LABEL_HEIGHT_OPTIONS`, and `x${height}`. Add a test named `legacy size components stay selectable` asserting source contains `new Set(` for option merging.

- [ ] **Step 2: Run the UI test**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/testPrint.test.ts`
Expected: FAIL because the page still uses one `#print-size` select.

- [ ] **Step 3: Implement the dropdowns**

In `frontend/src/pages/settings/PrintingPage.tsx`, parse `current.labelSize` into `widthValue` and `heightValue`. Build option arrays with `new Set` so a legacy `60` or `150` appears only when present in the saved value. Render two `Field`s labelled `Lebar label` and `Panjang label`; options show `${option} mm`. On width change, call `updateSetting('labelSize', \`${event.target.value}x${heightValue}\` as PrintingSettings['labelSize'])`. On height change, call `updateSetting('labelSize', \`${widthValue}x${event.target.value}\` as PrintingSettings['labelSize'])`. Replace `sizeLabel[settings.labelSize]` in the thermal notice with a computed `${widthValue} × ${heightValue} mm` string and delete the now-unused `sizeLabel` constant.

- [ ] **Step 4: Verify frontend**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build`
Expected: all tests pass, typecheck EXIT 0, build EXIT 0.

- [ ] **Step 5: Commit**

`git commit -m "feat: choose thermal width and length separately"`

---

### Task 5: Full verification and report

**Files:**
- Modify: `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md`
- Modify: `.superpowers/sdd/2026-11-23-printer-registration-and-label-size/progress.md`

**Interfaces:**
- Consumes: all four tasks above.
- Produces: report rows `T56+` and a fresh verification record.

- [ ] **Step 1: Run full backend verification**

Run: `cd backend && npm test && npm run typecheck && npm run build`
Expected: all pass.

- [ ] **Step 2: Run full frontend verification**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build`
Expected: all pass.

- [ ] **Step 3: Probe browser geometry**

Login `leader`, open `/settings/printing`. Select width `110`, length `80`, confirm preview `naturalWidth = 900`, `naturalHeight = 655`, inline size `110mm × 80mm`. Restore width `58`, length `80`, confirm preview `900×1241` and inline `58mm × 80mm`. Return settings to `printMode=a4_4up`, `labelSize=60x80`, `copies=2` and save.

- [ ] **Step 4: Append report rows**

Add rows `T56`–`T60` to the report table with columns `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`. Mark QR scanning and real thermal printer output `BLOCKED` until a physical printer is available.

- [ ] **Step 5: Commit**

`git commit -m "docs: report thermal size option verification"`
