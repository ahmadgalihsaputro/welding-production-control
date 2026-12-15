# Next Steps

## Completed
1. ~~Review Stage 4 Implementation~~ — COMPLETED. Core functions parameterized with capacity, ShiftConfig/ProductionCalendar loaded, operationalReady gate implemented.

## In Progress
2. **Approval & Release Implementation:** Backend implementation complete and verified. Review `STAGE4-APPROVAL-RELEASE-VERIFICATION.md` for test evidence.

## Pending Business Decisions (Block Production Planning Operational Readiness)
3. **S1 Overtime Configuration:** DB=9 min, Q-02=200 min. Admin must align `ShiftConfig.maxOvertimeMinutes` to 200 min. Currently blocks `operationalReady`.
4. **Production Calendar:** Create `AppSetting` with key `production-calendar` containing `workdays`, `holidays`, and `workingOverrides`. Blocks `operationalReady`.
5. **Cycle Time for 5 Parts:** 5220AU50, 5220BA42, 75110B000P, 75110C000P, 75114W000P still NULL. Blocks `operationalReady`.
6. **A-08 Efficiency Factor:** Pending decision on 85% correction. Blocks production planning calculation.

## Next Actions (After Business Decisions)
7. **Schema Migrations:** Execute additive migrations for approval/release fields on staging.
8. **Run DB Tests:** `npm run test:db` after migrations applied to staging.
9. **Production Planning Calculation:** Once business decisions resolved, `operationalReady` gate passes and full Stage 4 planning activates.

## Restrictions Maintained
- No database writes during audit/design phase
- No migrations executed yet
- No commits or pushes
- `STAGE4_PERSIST_ACTIVATED` remains `false`
- DB tests (`npm run test:db`) not run
