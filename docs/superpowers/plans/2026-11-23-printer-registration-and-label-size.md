# Printer Registration and Label Size Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make only database-registered, online printers printable, and make label size and copies affect the spool job.

**Architecture:** The backend discovers Windows printer names, stores the chosen name on the Device row, and resolves `printerId` to that name before spooling. Printing settings stay in `AppSetting`; the spool route reads them and builds a PowerShell `PrintDocument` with explicit paper size and copy count.

**Tech Stack:** Node/TypeScript, Express, Zod, Prisma/PostgreSQL, React/TypeScript, PowerShell `System.Drawing.Printing`.

**Spec:** `docs/superpowers/specs/2026-11-23-printer-registration-and-label-size-design.md`

## Global Constraints

- Branch stays `wpc-p1-p3-audit-fixes`. Do not push. Do not merge.
- TDD: write the failing test, see it fail, then write production code.
- Database tests use schema `wpc_audit` only. Migration SQL must not mention schema `public`.
- Backend must run on the same Windows PC as the printers.
- Keep current PNG canvas `900 × 1300`.
- `dpi` and `symbology` remain stored-only. Do not claim they change output.
- No hardware PASS without new physical evidence.
- Final report in Indonesian with columns `ID | Proses | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Bukti | Status`.

## Review Focus

- Unregistered printer: spool rejects with HTTP 400 before PowerShell runs. Test: Task 3 `printRegistration.test.ts`.
- Offline device or missing `windowsPrinterName`: spool rejects. Test: Task 3 `printRegistration.test.ts`.
- Size setting changed: generated PowerShell sets the exact `PaperSize` hundredths-of-inch values. Test: Task 4 `printSpool.test.ts`.
- Copies setting changed: generated PowerShell sets `PrinterSettings.Copies`. Test: Task 4 `printSpool.test.ts`.
- Non-Windows backend or no printers found: endpoint returns an empty list, not a crash. Test: Task 1 `windowsPrinters.test.ts`.

---

### Task 1: Detect Windows printers

**Files:**
- Modify: `backend/src/lib/printSpool.ts`
- Modify: `backend/src/routes/printing.ts`
- Create: `backend/tests/windowsPrinters.test.ts`
- Modify: `backend/tests/printAccess.test.ts`

**Interfaces:**
- Consumes: `SpoolRunner` from `backend/src/lib/printSpool.ts`.
- Produces:
  - `export type CommandOutputRunner = (command: string, args: string[]) => Promise<{ stdout: string }>`
  - `export async function listWindowsPrinters(runner?: CommandOutputRunner): Promise<string[]>`
  - `GET /api/printing/windows-printers` guarded by `requireRole('admin', 'leader')`.

- [ ] **Step 1: Write failing tests for parser and route guard**

`backend/tests/windowsPrinters.test.ts` must assert:
- `listWindowsPrinters` with a fake runner returning `"RICOH MP C4504\r\nEPSON L360 Series\r\n"` resolves to exactly those two names.
- `listWindowsPrinters` with empty stdout resolves to `[]`.
- the fake runner received `powershell.exe` and a command containing `Get-Printer`.

`backend/tests/printAccess.test.ts` must add an assertion that `printing.ts` contains `router.get('/windows-printers', requireRole('admin', 'leader'),`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx --no-install tsx --test tests/windowsPrinters.test.ts tests/printAccess.test.ts`
Expected: FAIL because `listWindowsPrinters` and the route do not exist.

- [ ] **Step 3: Implement detection**

In `backend/src/lib/printSpool.ts`, add `CommandOutputRunner` and `listWindowsPrinters`. Use PowerShell command `Get-Printer | Select-Object -ExpandProperty Name`. Trim lines and filter empty values.

In `backend/src/routes/printing.ts`, add `GET /windows-printers` after `router.use(authenticate)` and before `/spool`. Return `res.json(await listWindowsPrinters())`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx --no-install tsx --test tests/windowsPrinters.test.ts tests/printAccess.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/printSpool.ts backend/src/routes/printing.ts backend/tests/windowsPrinters.test.ts backend/tests/printAccess.test.ts
git commit -m "feat: detect local Windows printers"
```

### Task 2: Store the Windows printer name on Device

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20261123120000_device_windows_printer_name/migration.sql`
- Modify: `backend/src/routes/users.ts`
- Modify: `frontend/src/lib/masterApi.ts`
- Modify: `frontend/src/lib/printingApi.ts`
- Modify: `frontend/src/pages/users/DevicesPage.tsx`
- Create: `frontend/tests/printerRegistration.test.ts`

**Interfaces:**
- Consumes: `GET /api/printing/windows-printers` from Task 1.
- Produces:
  - `DeviceRecord.windowsPrinterName: string | null`
  - `DeviceInput.windowsPrinterName?: string | null`
  - `listWindowsPrinters(): Promise<string[]>` in `frontend/src/lib/printingApi.ts`

- [ ] **Step 1: Write failing frontend test**

`frontend/tests/printerRegistration.test.ts` must assert:
- `DevicesPage.tsx` imports `listWindowsPrinters`.
- `DevicesPage.tsx` renders `windowsPrinterName` inside a `<select>` when the form type is `Printer`.
- `masterApi.ts` declares `windowsPrinterName: string | null` on `DeviceRecord`.
- `printingApi.ts` exports `listWindowsPrinters`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/printerRegistration.test.ts`
Expected: FAIL.

- [ ] **Step 3: Add database column and API field**

Add `windowsPrinterName String?` to the Prisma `Device` model.

Create migration with only: `ALTER TABLE "Device" ADD COLUMN "windowsPrinterName" TEXT;`

Add `windowsPrinterName: z.string().nullable().optional()` to `deviceSchema` in `backend/src/routes/users.ts`. No other change needed in `saveDevice`; the field already passes through `data`.

- [ ] **Step 4: Add frontend types and API helper**

Add `windowsPrinterName: string | null` to `DeviceRecord` and `windowsPrinterName?: string | null` to `DeviceInput` in `masterApi.ts`.

Add `listWindowsPrinters()` to `printingApi.ts` using `api.get<string[]>('/printing/windows-printers')`.

- [ ] **Step 5: Add auto-detect dropdown to Device form**

In `DevicesPage.tsx`:
- keep `windowsPrinters` state;
- load it with `listWindowsPrinters()` on mount;
- include `windowsPrinterName: device.windowsPrinterName ?? null` in `openEditForm`;
- reset it in `emptyForm`;
- when `form.type === 'Printer'`, render a `Field` labeled `Nama printer Windows` containing a `<select id="device-windows-printer">` whose options come from `windowsPrinters`;
- bind `value` to `form.windowsPrinterName ?? ''` and `onChange` to set the field;
- show a disabled placeholder option when `windowsPrinters.length === 0`.

- [ ] **Step 6: Run tests and typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/printerRegistration.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/prisma/schema.prisma backend/prisma/migrations/20261123120000_device_windows_printer_name/migration.sql backend/src/routes/users.ts frontend/src/lib/masterApi.ts frontend/src/lib/printingApi.ts frontend/src/pages/users/DevicesPage.tsx frontend/tests/printerRegistration.test.ts
git commit -m "feat: register Windows printer name on device"
```

### Task 3: Resolve printer from database

**Files:**
- Create: `backend/src/lib/printRegistration.ts`
- Create: `backend/tests/printRegistration.test.ts`
- Modify: `backend/src/routes/printing.ts`

**Interfaces:**
- Consumes: `DeviceRecord.windowsPrinterName` shape from Task 2.
- Produces:
  - `export class PrintDeviceNotAllowedError extends Error`
  - `export function requirePrintDevice(device: { type: string; status: string; windowsPrinterName: string | null } | null): string`
  - `POST /api/printing/spool` now accepts `{ printerId: string; pngBase64: string }`.

- [ ] **Step 1: Write failing validation tests**

`backend/tests/printRegistration.test.ts` must assert:
- a valid online Printer with a name returns that exact name;
- `null` throws `PrintDeviceNotAllowedError`;
- `type: 'Scanner'` throws;
- `status: 'offline'` throws;
- `windowsPrinterName: null` or `''` throws.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx --no-install tsx --test tests/printRegistration.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement validator and wire the route**

Create `requirePrintDevice` with the four checks above.

In `printing.ts`:
- import `prisma`, `requirePrintDevice`, and `PrintDeviceNotAllowedError`;
- change `spoolSchema` to `{ printerId: z.string(), pngBase64: z.string().min(100) }`;
- look up `prisma.device.findUnique({ where: { id: body.printerId } })`;
- call `const printer = requirePrintDevice(device)`;
- pass `{ printer, pngBase64: body.pngBase64 }` to `spoolPngToPrinter` for now;
- map `PrintDeviceNotAllowedError` to HTTP 400 with message `Printer tidak terdaftar atau tidak online`;
- keep the existing print-role guard unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx --no-install tsx --test tests/printRegistration.test.ts tests/printAccess.test.ts tests/printSpool.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/printRegistration.ts backend/tests/printRegistration.test.ts backend/src/routes/printing.ts
git commit -m "feat: validate registered printer before spool"
```

### Task 4: Apply label size and copies

**Files:**
- Create: `backend/src/lib/printingSettings.ts`
- Modify: `backend/src/routes/settings.ts`
- Modify: `backend/src/lib/printSpool.ts`
- Modify: `backend/src/routes/printing.ts`
- Modify: `backend/tests/printSpool.test.ts`
- Create: `backend/tests/printingSettings.test.ts`

**Interfaces:**
- Consumes: `AppSetting` key `printing`.
- Produces:
  - `export type LabelSize = '100x150' | '80x100' | '60x80'`
  - `export function paperSizeFor(size: LabelSize): { width: number; height: number }`
  - `export async function getPrintingSettings(): Promise<{ labelSize: LabelSize; copies: number; ... }>`
  - `spoolPngToPrinter(input: { printer: string; pngBase64: string; labelSize?: LabelSize; copies?: number }, runner?: SpoolRunner): Promise<void>`

- [ ] **Step 1: Write failing settings and spool tests**

`backend/tests/printingSettings.test.ts` must assert:
- `readPrintingSettings(null)` returns `labelSize: '100x150'`, `copies: 1`;
- `readPrintingSettings({ labelSize: 'bad' })` falls back to defaults;
- `paperSizeFor('100x150')` returns `{ width: 3937, height: 5906 }`;
- `paperSizeFor('80x100')` returns `{ width: 3150, height: 3937 }`;
- `paperSizeFor('60x80')` returns `{ width: 2362, height: 3150 }`.

Add to `backend/tests/printSpool.test.ts`:
- spooling with `labelSize: '60x80'` and `copies: 2` produces a script containing `PaperSize('WPC Label', 2362, 3150)` and `PrinterSettings.Copies = 2`;
- the hardcoded allowlist is gone: `spoolPngToPrinter({ printer: 'Microsoft Print to PDF', ... })` now runs the fake runner.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts tests/printSpool.test.ts`
Expected: FAIL.

- [ ] **Step 3: Extract shared printing settings**

Create `printingSettings.ts` containing the current Zod schema, defaults, `readPrintingSettings`, and `getPrintingSettings()` reading `prisma.appSetting.findUnique({ where: { key: 'printing' } })`.

Modify `settings.ts` to import and re-use these exports. Delete its local copies.

- [ ] **Step 4: Extend spool script**

In `printSpool.ts`:
- remove `allowedPrinters` and `PrinterNotAllowedError`;
- export `LabelSize` and `paperSizeFor`;
- extend `SpoolInput` with optional `labelSize` and `copies`, defaulting to `'100x150'` and `1`;
- add to the PowerShell script: create `PaperSize('WPC Label', width, height)`, assign it to `$doc.DefaultPageSettings.PaperSize`, and set `$doc.PrinterSettings.Copies`.

Use only numeric values from `paperSizeFor`. Clamp `copies` to `1..10`.

- [ ] **Step 5: Read settings in the spool route**

In `printing.ts`, after resolving the device:
- `const settings = await getPrintingSettings()`;
- pass `labelSize: settings.labelSize` and `copies: settings.copies` to `spoolPngToPrinter`;
- remove the now-unused `PrinterNotAllowedError` import.

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd backend && npx --no-install tsx --test tests/printingSettings.test.ts tests/printSpool.test.ts tests/printAccess.test.ts tests/printRegistration.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/src/lib/printingSettings.ts backend/src/routes/settings.ts backend/src/lib/printSpool.ts backend/src/routes/printing.ts backend/tests/printSpool.test.ts backend/tests/printingSettings.test.ts
git commit -m "feat: apply label size and copies from settings"
```

### Task 5: Use registered printers in Production Queue

**Files:**
- Modify: `frontend/src/lib/printingApi.ts`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Modify: `frontend/tests/directPrint.test.ts`

**Interfaces:**
- Consumes: `listDevices()` from `masterApi.ts` and `DeviceRecord.windowsPrinterName` from Task 2.
- Produces: `spoolKanbanLabel(printerId: string, pngBase64: string): Promise<void>`.

- [ ] **Step 1: Write failing frontend tests**

Add assertions to `frontend/tests/directPrint.test.ts`:
- `ProductionQueuePage.tsx` does not contain `ALLOWED_PRINTERS`;
- it imports `listDevices`;
- it filters printers by `type === 'Printer'`, `status === 'online'`, and `windowsPrinterName`;
- `spoolKanbanLabel` posts `{ printerId, pngBase64 }` to `/printing/spool`;
- the printer select uses `printer.id` as its option value.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update API helper and queue UI**

Change `spoolKanbanLabel(printer: string, ...)` to `spoolKanbanLabel(printerId: string, ...)` and post `{ printerId, pngBase64 }`.

In `ProductionQueuePage.tsx`:
- remove `ALLOWED_PRINTERS`;
- load `listDevices()` into state;
- derive registered printers with the three filters above;
- default `printer` to the first registered printer id or `''`;
- render registered printers in the select with `value={printer.id}`;
- show the existing label text `Printer` with a `windowsPrinterName` hint;
- use `selectedPrinter?.windowsPrinterName ?? printer` only for the on-screen success message;
- pass `printerId` to `spoolKanbanLabel`;
- block `handleSpool` with a message when no registered printer exists.

- [ ] **Step 4: Run tests and typecheck**

Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/directPrint.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/printingApi.ts frontend/src/pages/production/ProductionQueuePage.tsx frontend/tests/directPrint.test.ts
git commit -m "feat: print only to registered printers"
```

### Task 6: Final verification and report

**Files:**
- Modify: `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md`
- Modify: `.superpowers/sdd/2026-11-23-kanban-preview-and-direct-print/progress.md`

**Interfaces:**
- Consumes: all previous tasks.

- [ ] **Step 1: Run full verification**

Run these from the worktree:
- `cd backend && npx --no-install tsx --test tests/*.test.ts`
- `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts`
- `cd frontend && npm run typecheck`
- `cd frontend && npm run build`
- `git status --short`

Expected: all tests PASS, typecheck PASS, build PASS, no unexpected changes.

- [ ] **Step 2: Apply migration only to `wpc_audit`**

Run the migration with `DATABASE_URL=postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit`. Verify `"Device"` in `wpc_audit` has column `windowsPrinterName`. Do not touch `public`.

- [ ] **Step 3: Update report and ledger**

Use the Indonesian table format from Global Constraints. State that physical paper size and QR scannability remain `BLOCKED` until new physical evidence exists. Record the deployment mismatch and the exact steps to run this worktree's servers.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/master/KanbanConfigPage.tsx frontend/tests/kanbanLabelPreview.test.ts docs/superpowers/specs/2026-11-23-printer-registration-and-label-size-design.md docs/superpowers/plans/2026-11-23-printer-registration-and-label-size.md docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md .superpowers/sdd/2026-11-23-kanban-preview-and-direct-print/progress.md
git commit -m "docs: record printer registration and preview fix"
```
