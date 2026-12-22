# Weekly Schedule Isolated UAT Runtime

## Intent
Provide a second local runtime for browser UAT that can connect only to `wpc_test_20261212/public`, without affecting current services on ports 4000 and 5174.

## Goals and constraints
- Backend UAT listens on `127.0.0.1:4001` only after environment URL validation and an actual Prisma identity check.
- Require `WPC_TEST_DB=1` and explicit `WPC_TEST_DATABASE_URL`; never use `.env` as a fallback.
- Require loopback host, port 5432, exact database `wpc_test_20261212`, and `schema=public`.
- Frontend UAT listens on `127.0.0.1:5175` and proxies `/api` to `127.0.0.1:4001`.
- Keep normal backend and frontend startup behavior unchanged.
- Add mock-backed guard and listener-failure tests; do not run services or access production.

## Non-goals
No database changes, operational configuration changes, Stage 4 actions, Weekly Schedule features, or modifications to existing service processes.

## Approach
Use a dedicated backend preload that validates the explicit test URL and installs it into Prisma's environment before application imports. A UAT-specific startup path verifies identity using the application's Prisma singleton before opening its listener. Make Vite's API proxy target environment-overridable while preserving port 5174 and backend 4000 defaults.

This is safer and smaller than a public diagnostic endpoint or reusing the unverified backend process.
