# WPC Weekly Schedule Audit Handoff

## Workspace Redesign — 2026-12-18

- Daftar: WPP sebagai identitas/tautan, periode collect, jumlah line, PN, demand, tanggal dibuat, status, filter history; API mencari sebelum `skip/take`.
- Editor: filter dan pagination 40 PN mempertahankan seluruh input; paste memetakan baris terlihat ke sumber tanpa menimpa baris tersembunyi. Bulk zero hanya untuk sel kosong PN terpilih dan butuh konfirmasi. Enter dapat lintas halaman; Tab native.
- Detail: grid Qty Collect tersimpan, ringkasan, alokasi, Backlog preview, Data Tersimpan, persetujuan, rilis, History. Actor/timestamp pembatalan tetap tersedia. Stage 4 gate tidak dibuka.
- Verifikasi saat ini: backend unit 326/326, frontend 295/295, kedua typecheck/build lulus. DB preflight menolak karena `WPC_TEST_DB=1 wajib.`; tidak ada DB tests. DOMShell `ECONNREFUSED`; tidak ada screenshot before/after maupun UAT visual/responsif.
- Scope: backend masih membatasi Robot G Assy. Fixture frontend 33 line/330 PN bukan bukti persist 33 line. Tidak ada DB/API produksi write, migrasi, kalkulasi, persetujuan, rilis, commit, atau push.

Date: 2026-12-17

## Scope

Audit Weekly Plan input, date/quantity mapping, live Cycle Time source, calculation preview, shift allocation, backlog, readiness, and browser UI. No production writes, calculation persistence, approval, release, commit, or push.

## Evidence

- Read-only PostgreSQL transaction used `wpc/public`.
- `ProductionPart` readback:
  - `5220BA42`: active Robot G Assy, Cycle Time 57 seconds, packaging 39.
  - `75110B000P`: active Robot G Assy, Cycle Time 56 seconds, packaging 25.
- Draft `WPP-261217-8R8C`: 775 pcs of `75110C000P`; live Cycle Time 57 seconds.
- Draft collect days are Dec 21–24, 2026: 194, 194, 194, and 193 pcs. Sum is 775.
- Shift 1 and Shift 2 are active, but both have `operatorCount=0`. No `production-calendar` AppSetting exists.
- Existing allocation fields are unset. No persistence was performed.
- `POST /:id/calculate` defaults to preview; explicit persistence query flags are required to persist.
- Unit allocation behavior assigns full demand to backlog when capacity is zero; status is `NO_ACTIVE_SHIFT`, not overload.
- `127.0.0.1:5173` refused connection. An existing `localhost:5174` tab was not treated as the active configured frontend.
- Backend unit tests passed 316/316; frontend tests passed 270/270. Backend and frontend typechecks passed. DB integration tests and builds were not run.

## Findings

- No Weekly Schedule code defect confirmed from available evidence.
- Historical Cycle Time notes do not match live readback for `5220BA42` and `75110B000P`. Do not change values without owner approval.
- Zero shift operators explain zero preview allocation and the full backlog. This is an Admin configuration blocker, not evidence of an allocation bug.
- Missing calendar setting blocks operational readiness.
- Browser inspection remains incomplete because configured frontend port 5173 is unavailable.

## Next

1. Start or restore the configured frontend at `http://127.0.0.1:5173/`.
2. Inspect Weekly Plan form and detail UI through authenticated Admin session; use read-only actions.
3. Confirm correct Cycle Time values with owner; do not edit production master data during audit.
4. Admin supplies actual operator counts and saves approved production calendar.
5. Recheck preview only after authorized configuration changes. Keep Stage 4 persistence, approval, and release disabled until all gates pass.

## Safety

- No DB or API mutation, migration, DDL, Cycle Time edit, ShiftConfig edit, calendar edit, stock/ledger change, calculate persistence, approval, release, commit, or push occurred.
- Existing unrelated workspace changes were left untouched.

## Browser/API Verification (2026-12-17)

- Authenticated Admin UI was available at `http://localhost:5174/production/weekly-plan`, the user-specified frontend. The old port-5173 refusal is superseded.
- Create form showed `0 hari kerja` and no parts because period dates were blank. Draft `WPP-261217-8R8C` showed 775 pcs, 4 workdays, and “Belum dihitung”.
- Read-only GET `/api/master/cycle-time` returned `5220BA42=57s`, `75110B000P=56s`, `75110C000P=57s`. Draft detail stores and displays 57s for `75110C000P`; live value matches.
- Read-only GET `/api/master/shifts`: both shifts active, `operatorCount=0`, S1 overtime 200 minutes, S2 overtime 150 minutes.
- Read-only GET `/api/settings/production-calendar`: Monday–Friday, no holidays, `source=default`.
- Existing collect split remains 194/194/194/193. Allocation fields are null. No calculation was run, so preview allocation/backlog and calculation-derived readiness warnings remain unverified.
- No visual defect confirmed. Screenshots were captured in DOMShell output but not saved as named image files.
- No write API, direct DB access, calculation, save, approval, release, code change, test/build, commit, or push occurred.

## Next

1. Confirm actual operator counts and saved production calendar with Admin; do not change them during this audit.
2. Confirm Cycle Time business values with owner; do not edit Master Data without approval.
3. Keep Stage 4 persistence, approval, and release disabled until all readiness gates pass.

## Preview Verification (2026-12-17)

- Authenticated Admin ran `Hitung (Preview)` only for existing draft `WPP-261217-8R8C` at `http://localhost:5174`.
- Preview demand is 775 pcs; allocation is 0; backlog is 775; S1/S2, overtime, spare, and overload are 0. Both displayed invariants passed.
- Demand split remains 194/194/194/193 across Dec 21–24. At 57 seconds/pc, daily backlog minutes are 184.30/184.30/184.30/183.35; total is 736.25 minutes.
- All four dates show no active shift, full backlog, and one partial kanban per date with no shift destination.
- Readiness warnings: provisional Cycle Time awaits owner confirmation; S1/S2 each have `operatorCount=0` (`SHIFT_CONFIG_INCOMPLETE`); `NO_ACTIVE_SHIFT`; and `CALENDAR_SOURCE` because calendar remains fallback.
- Data Tersimpan tab says no allocation has been saved. Preview is labeled unsaved. Screenshot captured in DOMShell output; no named image file saved.
- No calculation or UI defect confirmed. No data/config/code change, persistence, approval, release, test/build, commit, or push occurred.
- Preview used default request; no persistence flag was sent.

## Weekly Plan Qty Collect UX Implementation (2026-12-17)

- Daily collect entry now uses existing `WeeklyProductionPlanDay` rows. Blank and explicit zero remain distinct; all working dates must be supplied before save.
- Period changes retain matching date values and require confirmation before discarding entered values. Edit loads saved daily values without redistributing totals.
- Large part catalogs support search, grouping, bulk selection, pagination, keyboard navigation, and rectangular Excel paste.
- Default list includes all non-cancelled plans; cancelled plans use history. Released days display a badge without changing plan status. Draft cancellation reason is optional; actor and timestamp remain recorded.
- Accumulated durations display as hours to two decimals; Cycle Time stays seconds per piece. Stored/calculated minute units are unchanged.
- Backend unit 323/323; frontend tests 286/286; backend/frontend typechecks and builds passed. Frontend build retains the existing mixed static/dynamic `weeklyPlanApi.ts` import warning.
- Guarded DB preflight stopped before connection: `WPC_TEST_DB=1` and `WPC_TEST_DATABASE_URL` are unset. No DB tests ran.
- Read-only `GET /api/health` returned 200; `GET /api/weekly-plan` returned 401 without authentication. Configured frontend `http://127.0.0.1:5173/` refused connection.
- DOMShell browser inspection was blocked by its origin allow-list rejecting `chatgpt.com`. No UI screenshot, visual check, or responsive viewport check was captured.
- No production writes, calculation, persistence, approval, release, migration/DDL, Stage 4 activation, commit, or push.
- Browser UAT remains outstanding. Detailed verification: `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.

## Qty Collect Grid Follow-up (2026-12-17)

- Added a bounded scroll region with sticky date headers, sticky Part Number row headers, and a sticky corner header.
- Regression test covers scroll bounds and sticky date headers. Fresh frontend suite passed **287/287**; frontend typecheck and build passed.
- Build retains the existing mixed static/dynamic import warning for `frontend/src/lib/weeklyPlanApi.ts`.
- PostgreSQL tests were not run.
- DOMShell retry for `http://localhost:5174/production/weekly-plan` remains blocked by origin validation (`chatgpt.com` not allowed; only `localhost` and `127.0.0.1` allowed).
- No visual/responsive browser checks or authenticated app data were verified. No database/API mutation, save, calculation, persistence, approval, release, commit, or push occurred.
- UX handoff: `WPC-WEEKLY-SCHEDULE-UX-IMPROVEMENTS.md`.
