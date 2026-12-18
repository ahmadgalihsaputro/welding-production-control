# Stage 4 Operational Readiness Audit — Checkpoint

**Date:** 2026-12-17  
**Time:** End of audit session  
**Scope:** Read-only audit per PROMPT 4/5. No writes, no migrations, no activation.

---

## 1. Test Harness Safety — VERIFIED PASS

| Check | Result |
|-------|--------|
| `DATABASE_URL` assignment isolated to test process | ✅ `bootstrap.ts:61` only via `--import` in `test:db` |
| Parent env unchanged | ✅ Child process only |
| No `.env` reads | ✅ `WPC_TEST_DB` + `WPC_TEST_DATABASE_URL` only |
| Production DB inaccessible | ✅ Loopback + `wpc_test_*` + forbidden names enforced |
| Single URL source | ✅ `WPC_TEST_DATABASE_URL` |
| Prisma connects to `wpc_test_20261212` | ✅ Preflight `current_database()` exact match |
| Guard fail-closed | ✅ Throws if bootstrap missing or URL mismatch |

**Test Results:** 258 DB tests + 305 unit = **563 PASS** (0 failures).

---

## 2. Production Database Audit (READ ONLY)

### Migration Status
```
_prisma_migrations: 27 applied, 0 failed
3 pending (columns already exist in production):
- 20261212000000_add_stage4_allocation_fields
- 20261212000001_add_queue_item_no_sequence
- 20261214000000_add_approval_release_fields
```

### ShiftConfig
| Shift | workHours | maxOvertimeMinutes | operatorCount | active | Computed Capacity |
|-------|-----------|-------------------|---------------|--------|-------------------|
| S1    | 8         | 9                 | 0             | true   | **0** (INCOMPLETE) |
| S2    | 7         | 150               | 0             | true   | **0** (INCOMPLETE) |

### AppSetting production-calendar
```
NOT SET (0 rows) → fallback 'default' calendar → CALENDAR_SOURCE warning
```

### Cycle Times (5 Parts) — ALL POPULATED
| Part | models | cycleTime (sec) |
|------|--------|-----------------|
| 5220AU50 | {RN} | 57 |
| 5220BA42 | {RN} | 62 |
| 75110B000P | {RV} | 68 |
| 75110C000P | {RXMHEV} | 74 |
| 75114W000P | {RNE} | 81 |

**Note:** Previously claimed NULL — actually populated. `CYCLE_TIMES_PROVISIONAL` blocker in code is stale.

### QueueItem
- Sequence `QueueItem_no_seq`: **Does not exist**
- `MAX("no")`: **5**

---

## 3. Operational Blockers (Current)

| Blocker | Category | Source |
|---------|----------|--------|
| S1 `operatorCount = 0` | Config (Admin) | ShiftConfig DB |
| S2 `operatorCount = 0` | Config (Admin) | ShiftConfig DB |
| S1 `maxOvertimeMinutes = 9` vs 200 | Config (Admin) | ShiftConfig DB |
| `production-calendar` missing | Config (Admin) | AppSetting DB |
| A-02 Buffer 4h pending | Business | `stage4Operations.ts:4` hardcoded |
| A-06 Production date offset pending | Business | `stage4Operations.ts:5` hardcoded |
| A-08 Efficiency 85% pending | Business | `stage4Operations.ts:6` hardcoded |
| `CYCLE_TIMES_PROVISIONAL` (stale) | Business | `stage4Operations.ts:8` hardcoded |
| `STAGE4_OPERATIONS_ENABLED ≠ 'true'` | Ops/Infra | Env var |

**Q-02 enforcement at save time (2026-12-17):** Backend `shiftQ02Refine`, frontend `validateShiftConfigs`, and `ShiftsPage` input caps now reject S1 `workHours≠8` / `maxOvertime>200` and S2 `workHours≠7` / `maxOvertime>150` on create or update. Verified: typecheck + build + 305 unit tests pass. Existing DB values (S1 overtime=9, operatorCount=0 both) still require manual admin correction — enforcement is forward-only.

**`operationalReady` = false** (any blocker present). Preview allowed; persist/approve/release blocked.

---

## 4. Classification & Resolution Order

### Admin Config (3)
1. ShiftConfig: set `operatorCount ≥ 1` both, S1 `maxOvertimeMinutes = 200`
2. AppSetting: create `production-calendar` JSON
3. Env: `STAGE4_OPERATIONS_ENABLED=true`

### Business Decisions (4)
1. A-02: Confirm 4h buffer
2. A-06: Confirm production date offset
3. A-08: Confirm 85% efficiency
4. Confirm cycle times final → remove `CYCLE_TIMES_PROVISIONAL` from code

### DB Maintenance (2)
1. `prisma migrate resolve --applied` ×3 (DBA approval, columns exist)
2. Apply migration `20261212000001` (adds `QueueItem_no_seq`)

### Code Update (1)
- `backend/src/middleware/stage4Operations.ts`: remove `CYCLE_TIMES_PROVISIONAL` from `businessBlockers`

---

## 5. Recommended Safe Sequence

```
1. Admin: ShiftConfig operatorCount=1, S1 overtime=200
2. Admin: Create production-calendar AppSetting
3. Business: Finalize A-02, A-06, A-08, confirm cycle times
4. Code: Remove CYCLE_TIMES_PROVISIONAL from businessBlockers
5. Infra: STAGE4_OPERATIONS_ENABLED=true
6. DBA: migrate resolve --applied ×3
7. DBA: Apply 20261212000001 (adds QueueItem_no_seq)
8. Verify: npm run test:db on staging; operationalReady = true
```

---

## 6. Activation Gate Status

| Gate | Condition | Current |
|------|-----------|---------|
| Hard env gate | `STAGE4_OPERATIONS_ENABLED === 'true'` | ❌ FALSE (423) |
| Readiness gate | `readinessBlockers.length === 0` | ❌ 6+ blockers |
| Preview allowed | Always (via `guardStage4Calculation`) | ✅ |
| Persist/Approve/Release | Requires both gates | ❌ BLOCKED |

---

## 7. Files Updated This Session

- `STAGE4-OPERATIONAL-READINESS-AUDIT.md` (root) — added §8 Q-02 validation enforced
- `NEXT-STEP.md` (root) — added Q-02 validation completed item + S1 overtime note
- `PROGRESS.md` (root) — added Q-02 validation verified section
- `backend/src/routes/master.ts` — `shiftBaseSchema` + `shiftQ02Refine` + `shiftSchema` (POST) + partial superRefine (PATCH)
- `frontend/src/data/productionPlanning.ts` — `validateShiftConfigs` Q-02 checks
- `frontend/src/pages/master/ShiftsPage.tsx` — `workHours` input + `maxOvertime` caps
- This checkpoint

**No commits, no pushes, no DB writes, no migrations.**

## 8. Production Calendar Integration — 2026-12-17

- One source remains: `AppSetting` key `production-calendar`. No second table or calendar setting was added.
- Default calendar is Monday–Friday. Missing setting returns fallback for preview only and does not create an AppSetting.
- `GET /settings/production-calendar` and Admin `PUT /settings/production-calendar` now reach dedicated handlers; generic `/:key` routes previously shadowed them.
- Admin UI supports weekday edits, holiday add/remove, collective-leave candidate add/remove, working-override add/remove, and persistence. Saving unchanged default marks it configured.
- Weekly Plan form loads the same API calendar. Stage 4 calculation passes configured workdays, holidays, and working overrides to allocation/load leveling.
- Calendar precedence: working override > holiday > configured workdays. Collective leave is informational only.
- Scan target dates use same calendar and `Asia/Jakarta`; date-only planning keys remain timezone-neutral.
- Existing Stage 4 backlog stays attached to its plan day. Load leveling uses only feasible dates already in plan; it does not invent later dates while A-06 remains pending.
- Tests: calendar fallback + route save/readback + readiness (`CALENDAR_SOURCE`, invalid shift despite configured calendar) + weekend target + load leveling. Backend unit **311/311**, frontend **268/268**; both typechecks and builds pass. DB tests not run.
- Current production setting status last audited 2026-12-16: missing. No fresh production DB query or writes in this step.
- Remaining blockers: Admin must save/confirm calendar; ShiftConfig operator counts and S1 overtime mismatch; A-02/A-06/A-08; provisional cycle-time approval; `STAGE4_OPERATIONS_ENABLED` unset. Stage 4 remains inactive.

**No migration, production DB write, commit, or push.**
