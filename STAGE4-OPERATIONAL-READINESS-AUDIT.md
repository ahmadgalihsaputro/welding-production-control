# Stage 4 Operational Readiness Audit — 2026-12-16

**Scope:** Read-only audit of production DB, test harness safety, and operational blockers. No writes, no migrations, no activation.

---

## 1. Test Harness Safety — VERIFIED PASS

| Check | Result | Evidence |
|-------|--------|----------|
| `process.env.DATABASE_URL` assignment isolated to test process | ✅ | `bootstrap.ts:61` runs only via `--import=./tests/helpers/bootstrap.ts` in `test:db` script |
| Parent env unchanged | ✅ | Child process env only; no `.env` read |
| No `.env` reads | ✅ | `bootstrap.ts` uses only `WPC_TEST_DB` + `WPC_TEST_DATABASE_URL` |
| Production DB inaccessible | ✅ | `assertSafeTestDatabaseUrl` rejects non-loopback, non-`wpc_test_*` names, forbidden names (`wpc`, `postgres`, `template*`) |
| Single URL source | ✅ | `WPC_TEST_DATABASE_URL` only |
| Prisma connects to `wpc_test_20261212` | ✅ | `testDbGuard.ts` preflight `current_database()` exact match |
| Guard fail-closed | ✅ | `testDbGuard.ts` throws if bootstrap not initialized or URL mismatch |

**Conclusion:** Harness safe. 258 DB tests + 305 unit tests = 563 PASS confirmed.

---

## 2. Production Database Audit (READ ONLY)

### 2.1 Migration Status
```
_prisma_migrations: 27 applied, 0 failed
```
Three pending per runbook (not in table):
- `20261212000000_add_stage4_allocation_fields`
- `20261212000001_add_queue_item_no_sequence`
- `20261214000000_add_approval_release_fields`

All columns from pending migrations **already exist** in production (per runbook diff). Action: `migrate resolve --applied` after DBA approval.

### 2.2 ShiftConfig
| Shift | workHours | maxOvertimeMinutes | operatorCount | active | Computed Capacity |
|-------|-----------|-------------------|---------------|--------|-------------------|
| S1    | 8         | 9                 | 0             | true   | **0** (INCOMPLETE) |
| S2    | 7         | 150               | 0             | true   | **0** (INCOMPLETE) |

**Findings:**
- `operatorCount = 0` for both → `SHIFT_CONFIG_INCOMPLETE`, zero capacity (code line 132-139)
- S1 `maxOvertimeMinutes = 9` vs Q-02 accepted 200 → `SHIFT_CONFIG_MISMATCH`
- S2 `maxOvertimeMinutes = 150` matches rule (150)

### 2.3 AppSetting production-calendar
```
SELECT * FROM "AppSetting" WHERE key = 'production-calendar';
→ 0 rows
```
**Result:** Not configured. Code falls back to `source: 'default'` calendar (Mon–Fri, no holidays) and emits `CALENDAR_SOURCE` warning → blocks readiness.

### 2.4 Cycle Times (5 Parts)
| Part | models | cycleTime (sec) |
|------|--------|-----------------|
| 5220AU50 | {RN} | 57 |
| 5220BA42 | {RN} | 62 |
| 75110B000P | {RV} | 68 |
| 75110C000P | {RXMHEV} | 74 |
| 75114W000P | {RNE} | 81 |

**Finding:** All **populated** (not NULL as previously claimed). No `CYCLE_TIMES_PROVISIONAL` blocker from data. *Note: businessBlockers array still contains hardcoded `CYCLE_TIMES_PROVISIONAL` string — code must be updated when business confirms final.*

### 2.5 QueueItem Sequence
- Sequence `QueueItem_no_seq`: **Does not exist** (no sequences in public schema)
- `MAX("no")` from QueueItem: **5**

**Finding:** Migration `20261212000001_add_queue_item_no_sequence` additive — creates sequence. Current numbering works via fallback `MAX(no)+1` in `allocateQueueNo()`.

### 2.6 Activation Gate
```
process.env.STAGE4_OPERATIONS_ENABLED !== 'true' → HTTP 423 STAGE4_OPERATIONS_DISABLED
```
Env var not set → **hard gate active**. Even if all config fixed, Stage 4 operations blocked until env = `true`.

---

## 3. Operational Blockers (Current)

| Blocker | Category | Source | Status |
|---------|----------|--------|--------|
| S1 `operatorCount = 0` | Config (Admin) | ShiftConfig DB | Blocks: `SHIFT_CONFIG_INCOMPLETE` |
| S2 `operatorCount = 0` | Config (Admin) | ShiftConfig DB | Blocks: `SHIFT_CONFIG_INCOMPLETE` |
| S1 `maxOvertimeMinutes = 9` vs 200 | Config (Admin) | ShiftConfig DB | Blocks: `SHIFT_CONFIG_MISMATCH` (warning, not hard block) |
| `production-calendar` missing | Config (Admin) | AppSetting DB | Blocks: `CALENDAR_SOURCE` default fallback |
| A-02 Buffer 4h pending | Business | `stage4Operations.ts:4` hardcoded | Blocks: `A-02_PENDING` |
| A-06 Production date offset pending | Business | `stage4Operations.ts:5` hardcoded | Blocks: `A-06_PENDING` |
| A-08 Efficiency 85% pending | Business | `stage4Operations.ts:6` hardcoded | Blocks: `A-08_PENDING` |
| `CYCLE_TIMES_PROVISIONAL` | Business (stale) | `stage4Operations.ts:8` hardcoded | Blocks: data shows populated, but code still blocks |
| `STAGE4_OPERATIONS_ENABLED ≠ 'true'` | Ops/Infra | Env var | Hard gate: HTTP 423 |

**`operationalReady` behavior:** Returns `false` if ANY blocker present (line 368 weeklyPlan.ts). Blocks persist (approval/release) but NOT preview calculation (preview allowed via `guardStage4Calculation`).

---

## 4. Classification & Resolution Order

### 4.1 Code Issues (0 found)
No logic bugs. All warnings/blockers intentional design.

### 4.2 Config Requiring Admin Action (3)
1. **ShiftConfig S1/S2** — Set `operatorCount > 0` (e.g., 1 each). Update S1 `maxOvertimeMinutes = 200`.
2. **AppSetting `production-calendar`** — Create JSON with `workdays`, `holidays`, `workingOverrides`.
3. **Env var `STAGE4_OPERATIONS_ENABLED=true`** — Set in production environment.

### 4.3 Business Decisions Required (3)
1. **A-02** — Confirm 4-hour buffer rule.
2. **A-06** — Confirm production date offset rule.
3. **A-08** — Confirm 85% efficiency factor.
4. *Sub-item:* Remove `CYCLE_TIMES_PROVISIONAL` from `businessBlockers` array once cycle times confirmed final.

### 4.4 Database Operations (Maintenance Window)
1. **Resolve 3 pending migrations** — `prisma migrate resolve --applied <name>` ×3 (after DBA approval, columns already exist).
2. **Create `QueueItem_no_seq`** — Run migration `20261212000001_add_queue_item_no_sequence` (additive, no data risk).
3. *Optional:* Verify `allocateQueueNo()` uses sequence after migration.

---

## 5. Recommended Safe Resolution Sequence

```
1. Admin: Set ShiftConfig.operatorCount=1 (both), S1.maxOvertimeMinutes=200
2. Admin: Create AppSetting production-calendar
3. Business: Finalize A-02, A-06, A-08, confirm cycle times final
4. Code: Remove CYCLE_TIMES_PROVISIONAL from businessBlockers array
5. Infra: Set STAGE4_OPERATIONS_ENABLED=true
6. DBA (maintenance): prisma migrate resolve --applied ×3
7. DBA (maintenance): Apply migration 20261212000001 (adds QueueItem_no_seq)
8. Verify: npm run test:db on staging; operationalReady = true
```

Each step independent. No step requires prior step except (4) after (3), and (8) after all.

---

## 6. Files Needing Update After Business Decisions

| File | Change |
|------|--------|
| `backend/src/middleware/stage4Operations.ts` | Remove `CYCLE_TIMES_PROVISIONAL` from `businessBlockers`; update A-02/A-06/A-08 strings when approved |
| `backend/prisma/schema.prisma` | No change (migrations additive) |
| `backend/tests/unit/stage4HardGate.test.ts` | Update expected blockers if businessBlockers change |

---

## 7. Activation Gate Status

| Gate | Condition | Current |
|------|-----------|---------|
| Hard env gate | `STAGE4_OPERATIONS_ENABLED === 'true'` | ❌ FALSE (423) |
| Readiness gate | `readinessBlockers.length === 0` | ❌ 6+ blockers |
| Preview allowed | Always (via `guardStage4Calculation`) | ✅ |
| Persist/Approve/Release | Requires both gates pass | ❌ BLOCKED |

## 8. Code Change — Q-02 Validation Enforced (2026-12-17)

ShiftConfig create/update now enforces Q-02 at save time, preventing future mismatches:
- `backend/src/routes/master.ts`: `shiftQ02Refine` applied to `shiftBaseSchema.superRefine` (POST `/shifts`) and `shiftBaseSchema.partial().superRefine` (PATCH `/shifts/:id`). S1: `workHours` must be 8, `maxOvertimeMinutes` ≤ 200. S2: `workHours` must be 7, `maxOvertimeMinutes` ≤ 150.
- `frontend/src/data/productionPlanning.ts`: `validateShiftConfigs` adds same Q-02 checks.
- `frontend/src/pages/master/ShiftsPage.tsx`: `workHours` input field added; `maxOvertime` input capped at 200 (S1) / 150 (S2).
- Verified: backend typecheck + build + 305 unit tests pass; frontend typecheck + build pass.

**Note:** This prevents *future* bad config. Existing DB values (S1 overtime=9, operatorCount=0 both) still require manual admin correction — code enforcement does not retro-fix persisted data.

---

**Audit complete.** No writes performed. No migrations run. No commits.