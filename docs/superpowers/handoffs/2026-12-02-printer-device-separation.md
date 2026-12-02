# Printer Device Separation — Report

Date: 2026-12-02
Scope: Device Management, backend device validation, real spooler test print
Branch: main (local commit only, not pushed)

## Root cause

Device Management treated every device type as one form with one shared table. Three gaps followed:

1. Scanner pairing guidance rendered on the whole page, so it also appeared for Printer devices.
2. Printer fields were only guarded in the React form. The backend accepted a Printer without a Windows printer name and accepted scanner pairing codes on non-Scanner devices.
3. Printer rows had no test print action, even though the backend already had a real Windows spooler path (`spoolPngToPrinter`).

## Changed files

Frontend:
- `frontend/src/pages/users/DevicesPage.tsx` — tab filter (Semua / Scanner / Printer), scanner-only pairing guidance, printer-only guidance, printer-only fields, test print action, printer-specific connection labels, notes field.
- `frontend/src/lib/masterApi.ts` — `notes` on `DeviceRecord` and `DeviceInput`.
- `frontend/src/lib/printingApi.ts` — `testPrintDevice(deviceId)`.
- `frontend/tests/deviceManagementScannerCopy.test.ts` — separation and test print coverage.

Backend:
- `backend/src/routes/users.ts` — `deviceTypeIssues` type validation and type-aware save. Non-Scanner devices cannot store pairing codes. Non-Printer devices cannot store Windows printer name or default flag. A new Printer or a Printer type change requires a Windows printer name and connection type.
- `backend/src/routes/printing.ts` — `POST /api/printing/test-print`, admin/leader only, rate limited, validates the device as an online registered printer.
- `backend/src/lib/printSpool.ts` — `printTestPageToPrinter` sends a real page through the Windows spooler.
- `backend/tests/deviceRegistration.test.ts`, `backend/tests/printAccess.test.ts`, `backend/tests/printSpool.test.ts` — validation, authorization, and spool coverage.

## Schema / migration

- `backend/prisma/schema.prisma`: `Device.notes String?`.
- `backend/prisma/migrations/20261202093000_device_notes/migration.sql`:
  `ALTER TABLE "Device" ADD COLUMN "notes" TEXT;`
- Applied with `npx prisma migrate deploy` to `public`. Additive only. No data rewrite.

## Printer features

- Separate Printer tab and Printer-only form fields.
- Register and edit: name, model, location, assignment, connection type, active status, Windows printer name, default printer, optional notes.
- Scanner pairing code and pairing instructions are not rendered for Printer.
- Default printer is still exclusive per Printer type (application rule).
- Test print button per Printer row, disabled while offline or without a Windows printer name.
- Backend rejects invalid Printer/Scanner field combinations even if the client is bypassed.

## Supported connection types

- `wired` = USB / Windows-local printer.
- `wireless` = network printer added to the backend PC as a Windows printer queue.
- `bluetooth` is not offered for Printer in the UI.

The real print path is always the Windows spooler. WPC does not talk raw IP/PJL/ZPL and does not store printer network credentials.

## Does test print really send?

Yes. `POST /api/printing/test-print` calls `printTestPageToPrinter`, which runs a PowerShell `System.Drawing.Printing.PrintDocument` job against the exact `windowsPrinterName` and prints `WPC TEST PRINT` plus timestamp and printer name.

Honest limits:
- Success means the job reached the Windows spooler. It does not prove paper came out.
- An offline device or a missing Windows printer name returns HTTP 400: `Printer tidak terdaftar atau tidak online`.
- A spooler failure returns HTTP 502: `Test print gagal dikirim ke printer.`
- A network printer only works when Windows already has it as a queue.

Negative API check against the running backend:
- nonexistent device -> HTTP 400 `Printer tidak terdaftar atau tidak online`.
- Printer POST without Windows printer name and connection type -> HTTP 422 with both field errors.

## Test results

- Backend: 247/247 pass (`npm test`).
- Frontend: 163/163 pass (`npx tsx --test tests/*.test.ts`).
- Backend typecheck: pass (`npm run typecheck`).
- Frontend typecheck/build: pass (`npm run build`, includes `tsc -b`).
- Scanner regression suites (concurrency, idempotency, QR part number only) still pass.

## Physical printer results

Not verified. No physical printer and no registered Printer row are available in the current database. No physical print claim is made.

## Remaining limits

- Network printer IP/port/protocol are managed in Windows, not in WPC. Direct network printing is not implemented.
- Notes are informational; they are not part of any print payload.
- Online status is administrative. It does not prove a cable, Wi-Fi link, or paper path.
- Multi-scanner HID on one PC remains unsafe; the scanner path was not changed.

## Local commit

Local commit only. No push.
