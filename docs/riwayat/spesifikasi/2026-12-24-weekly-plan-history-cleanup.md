# Weekly Plan History and Safe Cleanup

**Status:** Approved for implementation (user: "jalankan")

## Intent

Keep the default Weekly Plan list focused on current work. Preserve completed plans as history, while allowing Admins to remove accidental plans and their unused ASSY queue items.

## Goals

- Add Admin actions beside Edit for cancelling and permanently deleting plans.
- Cancel eligible scheduled plans, delete their unused ASSY items, and free their release slots.
- Keep cancelled plans and their History events.
- Automatically show completed, past plans under a `Riwayat` filter.
- Permanently delete test plans only when no production, print, scan, or revision evidence exists.

## Non-goals

- Do not delete printed, scanned, completed, or otherwise used production records.
- Do not automatically delete plans or queue records.
- Do not change queue items that are unrelated to the selected plan.
- Do not alter user roles or existing plan revision behavior.

## Approaches considered

1. **Automatic history with guarded deletion — selected.** Derive history from plan dates and queue state. This reduces list clutter without a background job or data migration. Allow permanent deletion only for untouched plans and queue items.
2. **Manual archive.** Require Admin to archive each completed plan. This is explicit, but leaves the list crowded until someone acts.

Automatic history best matches the goal of keeping completed plans out of the default list. Guarded deletion preserves production evidence while allowing trial data removal.

## Design

### Automatic history

- Add a `Riwayat` list filter.
- The default active list excludes a plan only when its production end date (or period end date when absent) is before today, at least one non-archived linked queue item exists, and every non-archived linked queue item is fully printed or complete.
- Such a plan appears in `Riwayat`; a past plan with unfinished active items stays in the default active list.
- Ignore already-archived queue items when evaluating completion.
- Keep plan rows, queue rows, and existing History events in the database.
- Keep cancelled plans in the existing cancelled filter.
- Use the repository's existing date-only representation for the end-date comparison. Filtering is derived on request; it does not change status or need a background job.

### Cancel

- Show `Batalkan` to Admins for draft and approved plans, beside Edit.
- Keep draft cancellation behavior.
- For approved plans, lock the plan and inspect every linked queue item, including archived ones, in one transaction.
- Cancel only when every linked item is waiting, print-pending, unprinted, and has no print job, scan event, or production evidence.
- Delete those unused queue items and their release slots. Archiving alone would leave the unique slot reserved and block replacement schedules.
- Mark the plan cancelled, increment its revision, and append a History event with the optional cancellation reason and removed-item count.
- Reject cancellation if any item has started, printed, or been scanned. Preserve all related records and return a clear reason.

### Permanent delete

- Show `Hapus permanen` to Admins beside Edit for draft, approved, and cancelled plans. Keep the backend as the authority for eligibility.
- Allow deletion only when the plan has no previous or next revision and every linked queue item, active or archived, is waiting, print-pending, and has zero printed quantities.
- Reject deletion when any linked queue item has a print job or scan event; reject linked production/stock evidence not covered by those checks.
- In one locked transaction, delete eligible linked queue items, release slots, days, lines, and the plan.
- Let the existing History relation cascade with the plan.
- Confirm that deletion permanently removes the plan, its History, and every linked ASSY queue item.
- Return a clear conflict response when eligibility checks fail.

### Authorization and UI

- Enforce Admin-only authorization in both frontend visibility and backend routes.
- Keep action controls next to Edit in the existing Aksi column.
- Keep confirmation dialogs for both actions; cancellation reason remains optional as in the existing endpoint.
- Refresh the list after success and show the backend's safety reason after rejection.

## Safety constraints

- Use the existing `public` database only for read-only inspection.
- Do not mutate database rows during implementation or tests.
- Cover transaction behavior with unit mocks and test fixtures.
- Keep all current local changes uncommitted. Do not push.

## Acceptance criteria

- Past plans with printed or completed linked queue items leave the default list and appear in `Riwayat`.
- Plans with unprinted active queue items remain outside `Riwayat`.
- Admin can cancel an eligible approved plan; its unused ASSY items and slots are removed and History records the cancellation.
- Cancellation refuses plans with printed, scanned, or started linked queue items.
- Admin can permanently delete an untouched plan and all linked untouched ASSY items.
- Permanent deletion refuses plans with revision links, print jobs, scans, printed quantities, or progressed queue items.
- Non-Admins cannot cancel or delete through either UI or API.
- Existing draft cancellation and safe draft deletion behavior remain covered by tests.
