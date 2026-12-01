# Fixes for Kanban QR and Scan Issues

## Issue 1: Kanban QR contains full JSON, user wants only part number
- [ ] Change `kanbanQrValue()` in `kanbanLabelImage.ts` to return `data.partNumber` instead of `data.payload`
- [ ] Test that QR code now shows only part number

## Issue 2: HID scan doesn't go directly to production queue
- [ ] Understand the scan flow: HID → `/api/scan` → `processScanRequest` → `resolveKanbanScanCode` → `createProductionScanRequest`
- [ ] Problem: `resolveKanbanScanCode` for plain part number looks for completed boxes (collect flow), not production request flow
- [ ] Fix: Make HID scan with plain part number use production scan flow (create queue item directly)
- [ ] Option: Modify `resolveKanbanScanCode` or create new handler for HID scan with plain part number

## Testing
- [ ] Run backend tests
- [ ] Run frontend typecheck/build
- [ ] Manual verification (if services running)