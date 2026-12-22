# Stage 4 Test Simulation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let opted-in DB tests simulate Stage 4 readiness without opening the production gate.

**Architecture:** Update only the test-server module hook. Filter `STAGE4_OPERATIONS_DISABLED` from simulated readiness blockers, retaining every other blocker.

**Tech Stack:** Node.js test runner, TypeScript, existing `node:module` test hook.

**Spec:** `docs/superpowers/specs/2026-12-18-stage4-test-simulation-design.md`

## Global Constraints

- Keep `STAGE4_OPERATIONS_ENABLED` closed.
- Do not change production routes or middleware.
- Leave the two separate contract mismatches untouched.
- Run DB tests only against `wpc_test_local_20261218` on localhost port `5433`.
- Do not commit.

## Review Focus

- Gate remains closed without simulation: `stage4HardGate.test.ts` retains its existing 423 checks.
- Simulation removes only the disabled-gate blocker: Stage 4 HTTP persistence tests cover this.
- Other readiness blockers remain: existing readiness tests cover unrelated blockers.
- Authorization remains unchanged: Stage 4 HTTP integration tests exercise admin and non-admin paths.
- Default test-server behavior remains unchanged: tests without the simulation option retain the real gate.

---

### Task 1: Fix simulated Stage 4 readiness

**Files:**
- Modify: `backend/tests/helpers/testServer.ts`
- Test: `backend/tests/db/stage4PersistHttp.test.ts`
- Test: `backend/tests/db/stage4ApprovalReleaseHttp.test.ts`
- Regression: `backend/tests/unit/stage4HardGate.test.ts`

**Interfaces:**
- Consumes: `startTestServer({ simulateStage4BusinessApproval: true })`
- Produces: Test-only `stage4ReadinessBlockers` that filters only blockers beginning with `STAGE4_OPERATIONS_DISABLED:`.

- [ ] Run one existing persistence HTTP test with the isolated test DB and confirm it fails with `STAGE4_OPERATIONS_DISABLED`.
- [ ] In the test-only hook, filter that exact blocker prefix while preserving all other blockers.
- [ ] Run both Stage 4 HTTP integration files and the Stage 4 hard-gate unit tests.
- [ ] Run `npm run test:db` serially against the validated isolated database; expect only the two documented contract mismatches to remain.
