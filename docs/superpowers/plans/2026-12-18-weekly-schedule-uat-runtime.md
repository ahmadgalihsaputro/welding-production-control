# Weekly Schedule UAT Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add isolated UAT services on backend port 4001 and frontend port 5175, with backend startup restricted to the verified test database.

**Architecture:** A test-only preload validates `WPC_TEST_DB` and `WPC_TEST_DATABASE_URL` before application imports, then sets Prisma's datasource. UAT startup checks actual connection identity through the app Prisma singleton before listening. Vite proxy target becomes configurable with the existing port 4000 as default.

**Tech Stack:** Node.js, TypeScript, Prisma, Node test runner, Vite.

**Spec:** `docs/superpowers/specs/2026-12-18-weekly-schedule-uat-runtime-design.md`

## Global Constraints
- Only database `wpc_test_20261212`, loopback, port 5432, schema `public`.
- Do not inspect credential files or print secret values.
- Do not stop or modify running services.
- Do not perform database writes, Stage 4 actions, commits, or pushes.

## Review Focus
- Malformed or encoded URL components must fail without revealing credentials; test malformed and encoded credential inputs in guard tests.
- Duplicate or missing schema parameters must fail closed; test duplicate and absent schema.
- Prisma identity mismatch or query failure must prevent listening and disconnect the client; test both failure paths with mocks.
- Missing or invalid UAT mode variables must fail before application/Prisma imports; test preload validation before import.
- Normal Vite proxy defaults must remain unchanged; test default and override config.

---

### Task 1: UAT database target validation

**Files:**
- Create: `backend/src/uat/testDatabaseTarget.ts`
- Test: `backend/tests/unit/uatRuntime.test.ts`

**Interfaces:**
- Produces `validateUatDatabaseTarget(env: Readonly<NodeJS.ProcessEnv>)`, returning the validated URL and expected identity fields without logging the URL.

- [x] Write tests for valid target; rejected external host, wrong database, wrong port, non-public/missing/duplicate schema, missing URL, and secret redaction.
- [x] Run focused test first; confirm expected missing-export failure before implementation.
- [x] Implement exact-target validation and sanitized errors.
- [x] Run focused tests; confirm all pass.

### Task 2: Fail-closed backend startup

**Files:**
- Create: `backend/src/uat/bootstrap.ts`
- Create: `backend/src/uat/server.ts`
- Modify: `backend/package.json`
- Test: `backend/tests/unit/uatRuntime.test.ts`

**Interfaces:**
- Bootstrap validates explicit environment and sets `DATABASE_URL` before importing application code.
- Startup verifies `current_database()`, `current_schema()`, `inet_server_addr()`, and `inet_server_port()` with the app Prisma singleton. It listens on `127.0.0.1:4001` only after exact match; on failure it disconnects and exits non-zero.

- [x] Add mock tests proving startup does not listen after validation, query, or identity failure and disconnects Prisma.
- [x] Run focused tests; confirm expected missing-export failure before implementation.
- [x] Implement preload and guarded startup; keep normal `src/server.ts` unchanged.
- [x] Add a dedicated `uat` script using preload before the TypeScript entry point.
- [x] Run focused tests, backend typecheck, and backend build.

### Task 3: Frontend UAT proxy configuration

**Files:**
- Modify: `frontend/vite.config.ts`
- Test: `frontend/tests/weeklyPlanUatConfig.test.ts`

- [x] Add tests for default proxy target and `WPC_API_PROXY_TARGET` override.
- [x] Run focused test; confirm failure before implementation.
- [x] Make proxy target environment-overridable; preserve default port 5174 and target 4000.
- [x] Run focused test and frontend typecheck.

### Task 4: Operator commands and final verification

**Files:**
- No additional files.

- [x] Run all unit tests and relevant typechecks/builds.
- [x] Prepare PowerShell commands using secure input and isolated ports; commands are provided in the final report.
- [x] Confirm UAT ports remain closed and existing services remain running; no database connection was made during implementation checks.
