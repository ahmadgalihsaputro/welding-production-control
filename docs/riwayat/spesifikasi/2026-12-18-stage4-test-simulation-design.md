# Stage 4 Test Simulation Design

## Intent

Allow DB integration tests that explicitly simulate Stage 4 approval to exercise persistence while leaving the real Stage 4 gate closed.

## Approaches

- Filter only `STAGE4_OPERATIONS_DISABLED` in the test-only readiness simulation. This preserves other readiness checks and production behavior. Chosen.
- Set `STAGE4_OPERATIONS_ENABLED=true` in the test process. Rejected because it broadens gate activation and risks leaking into unrelated tests.
- Change production route readiness logic. Rejected because test setup, not production behavior, causes the failures.

## Scope

- In `backend/tests/helpers/testServer.ts`, remove only the disabled-gate blocker when `simulateStage4BusinessApproval` is enabled.
- Keep all other readiness blockers, authorization, transactions, and release behavior intact.
- Leave the two separate contract mismatches and all production code unchanged.
- Verify Stage 4 HTTP integration coverage, then rerun the serial DB suite against `wpc_test_local_20261218` on localhost port `5433`.
- Do not commit or change the Stage 4 activation setting.
