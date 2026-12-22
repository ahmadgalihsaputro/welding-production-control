# Weekly Plan Historical Qty Collect Preservation

## Intent

Editing notes or other non-quantity fields must not rewrite saved per-date customer demand.

## Goals

- Load saved daily quantities as stored, including explicit zero.
- Preserve values for dates retained after period changes.
- Set newly added dates to zero without shifting retained demand.
- Report nonzero quantities removed with dates outside the new period.
- Keep auto-distribution for new drafts and explicit weekly-quantity edits.
- Keep legacy drafts without daily rows editable.

## Non-goals and constraints

- No backend contract, database schema, Master Data, Stage 4, or Prioritas 1 changes.
- No automatic persistence or production allocation.
- Preserve blank weekly input as distinct from explicit zero.

## Approaches

1. Preserve/reconcile daily quantities in the existing form and keep its daily API payload. This is minimal because PATCH already stores submitted per-date quantities.
2. Redesign PATCH to preserve days when clients omit quantity data. This adds API branches and is unnecessary for the current form, which submits all daily values.

## Decision

Use approach 1. Load persisted `line.days` directly. On period changes, retain values on intersecting dates, set new dates to zero, and list nonzero removed dates and quantities. Update weekly total to the sum of retained dates. Editing weekly total explicitly continues using equal `distributeDays` behavior. For legacy draft lines with no day rows, retain existing even-distribution fallback.

## Verification

Use synthetic unit tests. Run targeted tests, all backend/frontend tests, typechecks, builds, and `git diff --check`. Verify Prioritas 1 regressions remain green. Do not access the office database, activate Stage 4, approve, release, commit, or push.
