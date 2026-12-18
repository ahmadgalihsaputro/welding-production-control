# Stage 4 — Managed Production Read-Only Audit Package

**Status: prepared; audit BLOCKED until an approved managed production runner is available.** This package does not connect to a database or authorize schema changes.

## Files

- `STAGE4-PRODUCTION-READONLY-AUDIT.sql` — guarded, read-only PostgreSQL audit for `psql`.
- `STAGE4-PRODUCTION-RECONCILIATION-PLAN.md` — findings template, conditional reconciliation advice, and DBA approval gates.

The SQL manifest compares production migration checksums against the current workspace files:

| Migration | SHA-256 |
|---|---|
| `20261212000000_add_stage4_allocation_fields` | `0113712904648847257a38dc83a36ed234f4637e70b258eed632061f84d4b803` |
| `20261216090000_queue_item_no_sequence` | `c8a1561ab74ddc446d6a3dc54acb1b262bd498f8bbaec02c09ac0493a8480307` |
| `20261216150000_stage4_reconciliation` | `c8b84e7a5847e2c125350b660620adfd079e2b4d7d11bdee540e3b96f67bfd16` |

These hashes cover exact `migration.sql` bytes. Recompute and review them if source files change before the managed audit.

## Execution instructions

1. Obtain DBA approval for a read-only production session and the exact approved connection endpoint, server address, port, and PostgreSQL `server_version_num`.
2. Select the DBA-managed connection profile in the approved runner. Do not pass or print a connection URL, read `.env`, or change `DATABASE_URL`.
3. Before loading the audit file, capture the runner's connection metadata (for `psql`, `\conninfo`) and compare its endpoint with the DBA-approved host. Redact user and service details from shared output if DBA policy requires it.
4. In that same session, provide the approved server identity variables and execute this file. Example shape; replace placeholders only inside the managed runner:

   ```text
   psql -X -v ON_ERROR_STOP=1 \
     -v audit_approved_server_addr=<DBA-approved-address> \
     -v audit_approved_server_port=<DBA-approved-port> \
     -v audit_approved_server_version_num=<DBA-approved-version-number> \
     -f STAGE4-PRODUCTION-READONLY-AUDIT.sql
   ```

   Let the runner select its managed connection. Do not add `-d` with a URL or expose credentials.
5. The file starts a transaction and sets it read-only. Its first database query checks `current_database()`, `current_schema()`, `transaction_read_only`, server address, port, and server version. It runs no catalog query unless all checks match. A mismatch aborts the transaction and exits nonzero.
6. Preserve complete output and runner session metadata. Do not run migration commands or sequence operations from the audit session.

Host matching uses the runner's connection metadata because PostgreSQL server-side SQL cannot reliably report the client-side DNS name used to reach it. Server address, port, and version are checked again inside the SQL guard.

## Read-only coverage

- Migration rows for the three source migration names: status, start/finish/rollback timestamps, recorded checksum, and exact checksum comparison.
- Stage 4 columns from migration SQL and `schema.prisma`: type, nullability, default, timestamp precision, and comparison result.
- Index definitions and validity, plus constraints, on the two planning tables and `QueueItem`.
- `QueueItem.no` type/default, row count, actual maximum and duplicates.
- Sequence existence, owner, ownership dependency, parameters, `last_value`, and `is_called`. The script never invokes `nextval()`.

`nominal_next_value_candidate` is computed from observed sequence state without advancing it. Sequence caching and values already reserved by open sessions can make the next value returned by a particular writer unknowable from a read-only snapshot.

## Example report structure

| Section | Result |
|---|---|
| Runner metadata | `[runner/session ID]`; approved endpoint `[host]`; host match `[yes/no]` |
| Identity gate | database `[value]`; schema `[value]`; read-only `[on/off]`; server address/port/version `[values]`; gate `[PASS/STOP]` |
| Migration | for each migration: status, `started_at`, `applied_at`, `rolled_back_at`, recorded checksum, repository checksum, match |
| Columns | for each expected column: actual type, nullability, default, precision, comparison |
| Indexes/constraints | names, definitions, validity, uniqueness, validation state |
| Queue number | `no` type/default; count; `MAX(no)`; nulls/duplicates |
| Sequence | existence; owner; owned table/column; increment/cache/cycle; `last_value`; `is_called`; nominal candidate |
| Decision | discrepancies; recommendation; required approvals; unresolved limits |

Never fill this template with the historical 2026-12-16 snapshot. Mark values unavailable unless this guarded audit produced them.

## DBA approvals required

- Approve the managed runner, production endpoint, and expected server identity.
- Approve the read-only audit session and its required catalog/table/sequence read privileges.
- Confirm session output handling and redaction rules.
- Review the completed findings and separately approve any future baseline, migration deploy, DDL, sequence operation, maintenance window, backup, and rollback plan.

This package performs none of those future changes. Stage 4 remains disabled. No production connection was attempted while preparing it.
