# Weekly Schedule Workspace Redesign Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. Track RED→GREEN for each behavior; do not commit or use worktrees.

**Goal:** Make Weekly Plan list, daily collect entry, and detail usable and visibly distinct at production scale.

**Architecture:** Extend existing React pages and shared pure grid helpers. Keep demand in the existing daily rows and Stage 4 controls closed. Search/filter the plan list on the server before pagination; keep all grid values in form state and paginate only rendered rows.

**Tech Stack:** React, TypeScript, existing CSS and components, Express/Prisma, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-17-weekly-plan-qty-collect-ux-design.md` plus the 2026-12-18 user request.

## Global Constraints

- Work in the primary workspace. No worktrees, commits, pushes, migrations, production writes, calculations, approvals, releases, or config changes.
- Keep Robot G Assy backend eligibility, old API payload, WPP code, Stage 4 gate, and business decisions unchanged.
- Browser read-only at `http://localhost:5174`; if bridge fails, implement and report the limit.

## Review Focus

- Search beyond the first page returns matching WPP and accurate pagination.
- Filtered grid edit and bulk zero do not omit or rewrite hidden values.
- 33 groups/300+ fixture rows remain addressable without rendering 300 cards.
- Excel paste to a filtered/paged grid writes complete underlying rows or rejects all cells.
- Tabs preserve preview/saved distinction, status, and audit history.

---

### Task 1: List and routing

**Files:** `backend/src/routes/weeklyPlan.ts`, `frontend/src/lib/weeklyPlanApi.ts`, `frontend/src/pages/production/WeeklyPlanListPage.tsx`, `frontend/src/styles/pages.css`, focused tests.

- [x] Add failing tests for server-side search/status pagination, WPP detail navigation, and visible list fields.
- [x] Run focused tests to verify RED.
- [x] Implement server search/status before pagination, compact professional list, status filters, and SPA navigation.
- [x] Verify focused tests GREEN.

### Task 2: Production-scale collect editor

**Files:** `frontend/src/lib/weeklyPlanGrid.ts`, `frontend/src/pages/production/WeeklyPlanFormPage.tsx`, `frontend/src/styles/pages.css`, focused tests.

- [x] Add failing tests for blank/zero/input normalization, 33/300 fixture filtering, selection, bulk zeros, paste across filtered rows, and keyboard next-cell behavior.
- [x] Run focused tests to verify RED.
- [x] Keep full state; render filtered/paged groups, add bounded sticky grid and confirmed bulk zero for blank selected cells, navigate on Enter.
- [x] Redirect create/edit to detail; verify focused tests GREEN. Tab and Shift+Tab remain native per spec.

### Task 3: Detail workspace

**Files:** `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, `frontend/src/styles/pages.css`, focused tests.

- [x] Add failing tests for WPP identity, consistent metrics, Qty Collect/Backlog/History tabs, status and cancellation audit.
- [x] Run focused tests to verify RED.
- [x] Reuse existing allocation/approval/release views, split backlog into its own tab, add saved-demand grid and history, simplify warning copy without changing gates.
- [x] Verify focused tests GREEN.

### Task 4: Verification and checkpoint

**Files:** `NEXT-STEP.md`, `PROGRESS.md`, both requested handoffs.

- [x] Run backend/frontend test, typecheck, build. Guarded DB preflight refused without `WPC_TEST_DB=1`; no DB tests.
- [x] Attempt read-only browser inspection. DOMShell failed with `ECONNREFUSED`; no named screenshots or responsive UAT.
- [x] Check diff, preserve unrelated edits, update checkpoints with evidence and outstanding risks.

Ruling: Preserve Robot G Assy backend eligibility instead of broadening production authorization for 33-line UI fixture. Multi-line persistence remains unverified and unavailable for other lines until explicitly scoped.
Ruling: Use native Tab/Shift+Tab navigation per approved spec, with Enter jumping across page boundaries. Native Tab does not auto-switch pages.
Final review: self-review; no subagent used under workspace instructions. Checked source-index paste mapping, unsaved preview labels, status/release predicates, audit fields, Stage 4 gate, and scoped CSS. Browser and PostgreSQL integration remain unverified.
