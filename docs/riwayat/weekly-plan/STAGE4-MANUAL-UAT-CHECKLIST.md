# Stage 4 Manual UAT Checklist

**Status: BLOCKED / PENDING**

Agent browser session was unavailable. No visual inspection or live Master Data,
ShiftConfig, or ProductionCalendar read was performed. Leave results blank until
user verifies them in the authenticated local application.

## Run details

| Field | Value |
|---|---|
| Tester | |
| Date/time | |
| Frontend URL | `http://localhost:5174` |
| Backend URL | `http://127.0.0.1:4000` |
| Browser/device/viewport | |
| Existing Weekly Plan ID/number | |
| Overall UAT status (PASS / FAIL / BLOCKED) | PENDING |

Do not record passwords, tokens, or database connection strings.

## 1. Weekly Plan modal

Open the create dialog, inspect it, then close without saving. Do not create a plan.

| Check | Status (PASS / FAIL / BLOCKED) | Actual result / notes |
|---|---|---|
| Dialog opens centered and stable; no route flash | | |
| Part/date/quantity validation appears for invalid or incomplete input | | |
| Cancel closes dialog without saving | | |
| Save button state/validation is clear; do not submit | | |
| Responsive layout at narrow and wide viewport; no overlap or clipped controls | | |
| Screenshot reference (optional) | | |

## 2. Master Data Cycle Time

Read values from **Master Data → Cycle Time & Capacity**. Record exact Part Number
shown by Master Data. Do not edit or save any value. `5220BA50` and `5220AU50` are
separate identifiers; record whichever appears and do not treat them as aliases.

| Requested identifier | Present? | Exact Part Number shown | Actual Cycle Time (detik/pcs) | Status (PASS / FAIL / BLOCKED) | Notes |
|---|---|---|---:|---|---|
| `5220BA50` (if listed) | | | | | |
| `5220AU50` (if listed) | | | | | |
| `5220BA42` | | | | | |
| `75110B000P` | | | | | |
| `75110C000P` | | | | | |
| `75114W000P` | | | | | |

For the first two rows, note which identifier exists. Do not infer a missing
identifier's value from the other one.

## 3. Compare Master Data with Weekly Plan calculation

Use an existing plan and an already available calculation result. If a preview
calculation is needed, confirm it is preview-only and do not request persistence.
Do not create a plan, persist, approve, or release.

| Exact Part Number | Master Data CT (s/pcs) | Allocation table CT (s/pcs) | Allocation pcs | Allocation total (min) | Backlog CT (s/pcs) | Backlog pcs | Backlog total (min) | Shift destination / “Tidak dialokasikan” | Status (PASS / FAIL / BLOCKED) | Notes |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| | | | | | | | | | | |
| | | | | | | | | | | |
| | | | | | | | | | | |
| | | | | | | | | | | |
| | | | | | | | | | | |

Verify each table's displayed Cycle Time matches Master Data for the same exact
Part Number. Backlog must say **Tidak dialokasikan**. Record mismatches; do not
correct Master Data during this UAT.

## 4. ShiftConfig — read-only

Read through **Shift & Working Hours** or its existing GET view. Do not toggle,
edit, or save.

| Shift | workHours | maxOvertimeMinutes | operatorCount | active? | Status (PASS / FAIL / BLOCKED) | Notes |
|---|---:|---:|---:|---|---|---|
| Shift 1 | | | | | | |
| Shift 2 | | | | | | |

## 5. ProductionCalendar — read-only

| Check | Actual result | Status (PASS / FAIL / BLOCKED) | Notes |
|---|---|---|---|
| `production-calendar` AppSetting exists? | | | |
| Calendar shown as saved or fallback? | | | |
| Fallback clearly marked preview-only? | | | |
| Workdays/holidays/overrides visible, if saved | | | |

Do not save or modify calendar settings.

## 6. Existing Weekly Plan allocation and readiness

Use an existing plan/result only. Do not create a plan or request persist,
approval, or release.

| Check | Actual result | Status (PASS / FAIL / BLOCKED) | Notes |
|---|---|---|---|
| Existing plan ID/number and result timestamp | | | |
| Shift 1 allocated pcs | | | |
| Shift 2 allocated pcs | | | |
| Backlog pcs | | | |
| Demand equals allocated pcs plus backlog pcs? | | | |
| Allocation status (`OK`, `OVERLOAD`, `NO_ACTIVE_SHIFT`, or other) | | | |
| Overload minutes | | | |
| With operatorCount zero, no capacity is fabricated; shift pcs stay zero and demand remains backlog | | | |
| “Tanpa Shift Aktif” shown when no valid shift capacity exists | | | |
| No normal-overload classification when capacity is zero | | | |
| Calendar fallback result is marked preview-only | | | |

## 7. Findings and evidence

| Finding ID | Date/time | Screen / API GET | Finding | Severity | Screenshot/file (optional) | Status (PASS / FAIL / BLOCKED) |
|---|---|---|---|---|---|---|
| | | | | | | |
| | | | | | | |
| | | | | | | |

### Final disposition

| Field | Value |
|---|---|
| Overall status (PASS / FAIL / BLOCKED) | PENDING |
| Remaining blockers | |
| Follow-up owner | |
| Follow-up date | |

Do not mark overall PASS while any required check remains blank or BLOCKED.
