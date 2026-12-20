# Weekly Schedule UAT UI Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open Weekly Schedule operational UI only in explicitly opted-in UAT builds.

**Architecture:** A small pure helper accepts Vite mode and the opt-in string. `WeeklyPlanDetailPage` uses that helper while retaining backend readiness checks; Vite preview keeps the isolated API proxy.

**Tech Stack:** TypeScript, React 18, Vite `^5.4.11` (installed 5.4.21), Node.js test runner.

**Spec:** `docs/superpowers/specs/2026-12-20-weekly-schedule-uat-ui-gate-design.md`

## Global Constraints

- Enable UI gate only when Vite mode is `uat` and `VITE_WPC_UAT_STAGE4=true`.
- Keep default, development, and production UI gates closed.
- Keep backend UAT database identity verification before listener startup.
- Use `WPC_API_PROXY_TARGET=http://127.0.0.1:4001` for isolated UAT preview.
- Do not touch live databases, printers, stock, or operational gates.
- Do not add dependencies or change schemas.
- Preserve existing local changes; do not commit, push, merge, or rebase.

## Review Focus

- `uat` plus exact `true` opens gate; test the positive case.
- Production plus `true` stays closed; test it explicitly.
- Development and default modes stay closed; test both.
- Missing, false, uppercase, or non-boolean opt-in strings stay closed; test each.
- Backend readiness remains required; preserve the existing assertion for `operationalReady`.

---

### Task 1: Add the explicit UAT-only UI gate

**Files:**
- Create: `frontend/src/lib/weeklyPlanUatGate.ts`
- Modify: `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`
- Modify: `frontend/tests/weeklyPlanUatConfig.test.ts`
- Modify: `frontend/tests/weeklyPlanStage4Phase5.test.ts`
- Verify: `frontend/vite.config.ts`

**Interfaces:**
- Produces: `isWeeklyPlanUatGateEnabled(mode: string, optIn: string | undefined): boolean`
- `WeeklyPlanDetailPage` passes `import.meta.env.MODE` and `import.meta.env.VITE_WPC_UAT_STAGE4`.
- `stage4OperationsEnabled` must still require `result?.operationalReady === true`.

- [ ] **Step 1: Add a failing gate matrix test**

In `frontend/tests/weeklyPlanUatConfig.test.ts`, assert:

```ts
assert.equal(isWeeklyPlanUatGateEnabled('uat', 'true'), true)
assert.equal(isWeeklyPlanUatGateEnabled('uat', 'false'), false)
assert.equal(isWeeklyPlanUatGateEnabled('uat', undefined), false)
assert.equal(isWeeklyPlanUatGateEnabled('uat', 'TRUE'), false)
assert.equal(isWeeklyPlanUatGateEnabled('uat', '1'), false)
assert.equal(isWeeklyPlanUatGateEnabled('development', 'true'), false)
assert.equal(isWeeklyPlanUatGateEnabled('production', 'true'), false)
```

Replace the stale `STAGE4_PERSIST_ACTIVATED = false` source assertion in `weeklyPlanStage4Phase5.test.ts` with assertions for the helper-based gate and the unchanged backend-readiness condition.

- [ ] **Step 2: Run focused tests and verify failure**

Run from `frontend/`:

```bash
node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanUatConfig.test.ts tests/weeklyPlanStage4Phase5.test.ts
```

Expected: FAIL because `weeklyPlanUatGate.ts` does not exist yet.

- [ ] **Step 3: Implement the gate**

Add `isWeeklyPlanUatGateEnabled` in `frontend/src/lib/weeklyPlanUatGate.ts`. Return true only when `mode === 'uat' && optIn === 'true'`. Import it in `WeeklyPlanDetailPage.tsx` and initialize `STAGE4_PERSIST_ACTIVATED` from the two Vite environment values.

- [ ] **Step 4: Run focused tests**

Run the command from Step 2.

Expected: all gate matrix and Stage 4 guard tests pass.

- [ ] **Step 5: Verify proxy and frontend gates**

Confirm `frontend/vite.config.ts` keeps `/api` proxy targets on both `server` and `preview`. Confirm `weeklyPlanUatConfig.test.ts` covers the default target and explicit isolated override.

Run from `frontend/`:

```bash
npm test
npm run typecheck
npm run build
VITE_WPC_UAT_STAGE4=true npm run build -- --mode uat
VITE_WPC_UAT_STAGE4=true npm run build -- --mode production
```

Expected: all tests, typecheck, and builds pass; only the `uat` build opens the frontend gate.

- [ ] **Step 6: Record boundary**

Record gate and build results in the Task 8 SDD ledger. Do not mark Task 8 complete until guarded browser UAT and all Task 8 acceptance gates pass.
