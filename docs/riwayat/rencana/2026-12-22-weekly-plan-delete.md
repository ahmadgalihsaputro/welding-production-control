# Weekly Plan Permanent Delete Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Let Admin permanently delete safe draft Weekly Plans without removing the existing cancel-and-retain-History action.

**Architecture:** Add a small backend deletion service that validates and deletes within the existing locked transaction pattern. Add a separate frontend Hapus action using the shared confirmation dialog and API client.

**Tech Stack:** React, TypeScript, Express, Prisma, Node.js test runner.

**Spec:** `docs/riwayat/spesifikasi/2026-12-22-weekly-plan-delete.md`

## Global Constraints

- Add `DELETE /weekly-plan/:id`; require Admin on the backend.
- Permit deletion only for `draft` plans with no revision-chain or production references.
- Preserve the existing cancel endpoint and its History behavior.
- Delete dependent draft days before lines, then delete the plan in one transaction.
- Deleting the plan removes its History events permanently.
- Do not modify existing database records or run database-mutating tests.

## Review Focus

- Plan status changes before deletion: lock and check status inside the transaction; test that no writes occur.
- Released production references exist: reject deletion; test that dependent records remain untouched.
- Plan belongs to a revision chain: reject deletion; test both linked directions.
- A child delete fails: propagate the error and never return `204`; Prisma transaction provides rollback.
- User is not Admin: backend route denies deletion; verify `requireRole('admin')` is attached.

---

### Task 1: Add safe backend deletion endpoint

**Files:**
- Create: `backend/src/modules/weekly-plan/weeklyPlanDelete.ts`
- Modify: `backend/src/modules/weekly-plan/weeklyPlanRoutes.ts`
- Test: `backend/tests/unit/weeklyPlanDelete.test.ts`

**Interfaces:**
- Consumes: `lockWeeklyPlan(tx: Prisma.TransactionClient, planId: string)`.
- Produces: `deleteDraftWeeklyPlan(id: string): Promise<'deleted' | 'not-found' | 'not-draft' | 'has-dependencies'>`.
- Endpoint: `DELETE /weekly-plan/:id`; success returns `204`, missing plan returns `404`, and unsafe state returns `409`.

- [ ] **Step 1: Write failing unit tests**

Test successful draft deletion order: days, lines, plan. Test missing plan, non-draft status, both revision-link directions, release references, and propagated transaction failure. Assert rejected cases perform no delete calls and the route requires Admin.

- [ ] **Step 2: Run focused tests and verify RED**

Run from `backend/`:
`node --import=tsx --import=./tests/helpers/unitEnv.ts --test tests/unit/weeklyPlanDelete.test.ts`

Expected: Tests fail because deletion service and route do not exist.

- [ ] **Step 3: Implement the transaction service and route**

Wrap all reads and writes in `prisma.$transaction`. Lock the plan before checking it. Reject any non-draft plan, revision-chain reference, or production-release reference. Delete eligible draft days, then lines, then the plan. Keep the existing cancel route unchanged.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run from `backend/`:
`node --import=tsx --import=./tests/helpers/unitEnv.ts --test tests/unit/weeklyPlanDelete.test.ts`

Expected: All safe-delete, guard, and transaction-failure tests pass.

### Task 2: Add separate permanent-delete action

**Files:**
- Modify: `frontend/src/lib/weeklyPlanApi.ts`
- Modify: `frontend/src/pages/production/WeeklyPlanListPage.tsx`
- Test: `frontend/tests/weeklyPlanDelete.test.ts`

**Interfaces:**
- Produces: `deleteWeeklyPlan(id: string): Promise<void>` calling `DELETE /weekly-plan/${encodeURIComponent(id)}`.
- UI: Keep Batalkan; show Hapus only to Admin for draft plans.

- [ ] **Step 1: Write failing frontend contract tests**

Assert Hapus uses the new API, appears only for Admin draft rows, confirms permanent removal of the plan and History, and leaves Batalkan available. Assert success shows a notice and reloads the list; API failure keeps the row and shows an error.

- [ ] **Step 2: Run focused test and verify RED**

Run from `frontend/`:
`node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanDelete.test.ts`

Expected: Assertions for the new API and Hapus action fail.

- [ ] **Step 3: Add API call and UI flow**

Use the existing `Button` and `useConfirmation`. Show the plan number and irreversible History removal in confirmation copy. Keep cancel as the safe focused action. On success, show notice and reload the list; on error, keep the row and show the API error. Use `XCircle` for Batalkan and `Trash2` for Hapus so icons do not imply the same action.

- [ ] **Step 4: Run focused test and verify GREEN**

Run from `frontend/`:
`node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanDelete.test.ts`

Expected: All UI contract assertions pass.

### Task 3: Run regression gates

- [ ] **Step 1: Run backend unit tests, typecheck, and build**

Run from `backend/`: `npm test`, `npm run typecheck`, and `npm run build`.

- [ ] **Step 2: Run frontend tests, typecheck, and build**

Run from `frontend/`: `npm test`, `npm run typecheck`, and `npm run build`.

Expected: All tests pass; both typechecks and builds pass. Do not run database tests.
