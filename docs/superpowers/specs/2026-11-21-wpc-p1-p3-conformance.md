# WPC P1-P3 Conformance Fix Spec

**Goal:** Close the P1-P3 findings from the 2026-11-21 workflow conformance audit without unrelated refactoring.

**Source of truth:** The three WPC workflow steps supplied by the user. The audit report and `PRD.md` are context only.

## Decisions from the user

1. Workspace: isolated git worktree on branch `wpc-p1-p3-audit-fixes`.
2. Scan identity: `POST /api/scan` requires a logged-in user with an operational role. Pairing code stays as device credential. Audit actor becomes the authenticated user.
3. Queue timing: Sub Assy scan creates its queue item immediately. Assy scan still creates a pending request for admin allocation.
4. Print permission: only `operator_assy` and `leader`.
5. Supplier line: some parts have no line yet. Accept the scan when line cannot be derived; store `null`. Reject only an explicitly supplied invalid line.

## Requirements

### P1 - operational safety

- R1: `POST /api/scan` requires JWT. Allowed roles: `operator_assy`, `operator_sub_assy`, `operator_both`, `leader`, `admin`. `management` is denied.
- R2: Production scan type must match role capability. `operator_assy` scans only `Assy`; `operator_sub_assy` scans only `Sub_Assy`; `operator_both`, `leader`, `admin` scan both. Supplier scans are allowed for all R1 roles.
- R3: Audit and `requester` fields on scan-created records use `req.user.name`, not scanner name. Device name remains in the response for traceability.
- R4: A kanban already recorded in `CompletedBox` cannot be scanned again. A stable source key is stored from scan through queue item to completed box.
- R5: Print endpoint allows only `operator_assy` and `leader`. Operator role is additionally restricted to assigned line and type; leader may print all lines.
- R6: Shift configuration has one source: `ShiftConfig` in PostgreSQL. Frontend master page reads/writes the API. Frontend shift helpers consume that loaded config, not `localStorage`.

### P2 - workflow conformance

- R7: `MaterialRequest` stores a nullable target `line`. The scan path fills it from the QR payload `line`, then from a linked `ProductionPart.line`, then leaves it `null`.
- R8: Scanning a supplier kanban only creates a waiting queue request. Closing that request in the supplier queue deducts `store` and writes a `Supply Issue` ledger entry atomically. A request already marked `stockMovedAtScan` or already closed must not deduct a second time. Manual non-supplier receiving still adds stock on close. Superseded by `docs/superpowers/specs/2026-11-21-wpc-audit-corrections-design.md`.
- R9: Supplier queue UI shows the target line and a correct quantity notice for both supplier and production scan results.
- R10: Sub Assy scan creates a `QueueItem` immediately on the barcode line with `targetShift` from the barcode. Assy scan keeps the current pending-request path.
- R11: Empty-state copy states the real rule: Sub Assy fills on scan; Assy fills after admin allocation.

### P3 - business rules and tests

- R12: Allocation endpoint uses `ShiftConfig` work hours and `ProductionPart.cycleTime` to evaluate load. It rejects a requested shift that exceeds capacity or is clearly less fair than the alternative, with the suggested shift in the error.
- R13: Allocation response includes the computed load and chosen shift. Allocation audit records the computed decision.
- R14: Every non-trivial new decision helper has a unit test that was observed failing before implementation. Tests remain pure; no database or E2E test is claimed.

## Out of scope

- Adding new roles such as `operator_collect` or `supply`.
- Physical scanner/printer integration.
- Reworking workday configuration, which stays local until a separate decision.
- Data backfill for existing material rows without a line.
