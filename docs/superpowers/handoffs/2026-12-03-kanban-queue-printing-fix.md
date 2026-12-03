# Kanban Queue Printing Fix — 2026-12-03

**Status:** Implementation complete. Local commit only; no push.

## What changed

- Leader queue labels now render from `/api/production/queue/:id/label` and print through `/api/printing/spool`, the existing Windows Spooler path.
- Queue print sends one label per request, forces one copy in `thermal_single` mode, and validates the printer, queue access, configured Kanban quantity, and remaining quantity.
- Added idempotent queue print job records and a separate `QueueItem.printStatus` state (`pending`, `printing`, `printed`, `unknown`). Printing does not create a `CompletedBox`, change production status, or update stock.
- Spool results that cannot be confirmed are held as `unknown`; the UI blocks another print and tells the operator to check the printer first.
- The legacy bulk route and metadata-only label-print route now return HTTP 410 instead of mutating production data or claiming a label was sent.
- Removed priority/reorder controls from the Leader queue cards and refreshed the cards with responsive grid and card-width-based layout.

## Database

Additive migration: `backend/prisma/migrations/20261203130000_queue_print_spool_status/migration.sql`.

The migration has **not** been applied. The configured database target was not confirmed, so no database was changed or reset. Apply the migration to the intended database before running the updated backend against it.

## Verification

- Prisma schema validation: passed.
- Backend typecheck and build: passed.
- Focused backend queue-print/access/spool tests: 20 passed.
- Frontend tests: 175 passed.
- Frontend production build: passed.
- Full backend test run: database-backed scan tests failed because the configured database does not have the updated schema; migration was not applied.
- Prisma client generation reported Windows `EPERM` while replacing the query-engine DLL because backend processes were running. Generated client types were updated; backend typecheck/build passed.
- Physical printer output: not tested.

## Follow-up

1. Confirm the intended database and apply the additive migration.
2. Restart the backend so it loads the generated client and updated routes.
3. Test one label on the registered printer and verify the queue item print status and history.
