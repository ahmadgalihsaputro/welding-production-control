-- Stage 4 production schema audit. psql-compatible; read-only transaction only.
-- Run only through the DBA-approved managed production runner.
-- This script never calls nextval(), writes rows, or changes schema/history.

\set ON_ERROR_STOP on

\if :{?audit_approved_server_addr}
\else
  \echo 'Required psql variable missing: audit_approved_server_addr'
  \quit 3
\endif
\if :{?audit_approved_server_port}
\else
  \echo 'Required psql variable missing: audit_approved_server_port'
  \quit 3
\endif
\if :{?audit_approved_server_version_num}
\else
  \echo 'Required psql variable missing: audit_approved_server_version_num'
  \quit 3
\endif

BEGIN;
SET TRANSACTION READ ONLY;

-- Gate: no catalog query runs unless every server-side identity check passes.
SELECT current_database() = 'wpc'
   AND current_schema() = 'public'
   AND current_setting('transaction_read_only') = 'on'
   AND inet_server_addr() IS NOT NULL
   AND inet_server_addr()::text = :'audit_approved_server_addr'
   AND inet_server_port() = :'audit_approved_server_port'::integer
   AND current_setting('server_version_num') = :'audit_approved_server_version_num'
   AS audit_identity_ok
\gset

\if :audit_identity_ok
  SELECT current_database() AS database_name,
         current_schema() AS schema_name,
         current_setting('transaction_read_only') AS transaction_read_only,
         inet_server_addr()::text AS server_address,
         inet_server_port() AS server_port,
         current_setting('server_version') AS server_version,
         current_setting('server_version_num') AS server_version_num;
\else
  \echo 'STOP: production identity or read-only transaction check failed; no catalog query executed.'
  ROLLBACK;
  \quit 3
\endif

-- Repository checksums: SHA-256 of the three migration.sql files in this package's source revision.
WITH expected(migration_name, expected_sha256) AS (
  VALUES
    ('20261212000000_add_stage4_allocation_fields', '0113712904648847257a38dc83a36ed234f4637e70b258eed632061f84d4b803'),
    ('20261216090000_queue_item_no_sequence',       'c8a1561ab74ddc446d6a3dc54acb1b262bd498f8bbaec02c09ac0493a8480307'),
    ('20261216150000_stage4_reconciliation',        'c8b84e7a5847e2c125350b660620adfd079e2b4d7d11bdee540e3b96f67bfd16')
)
SELECT e.migration_name,
       CASE
         WHEN m.migration_name IS NULL THEN 'not_recorded'
         WHEN m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL THEN 'applied'
         WHEN m.rolled_back_at IS NOT NULL THEN 'rolled_back'
         WHEN m.logs IS NOT NULL THEN 'failed'
         ELSE 'in_progress_or_unknown'
       END AS migration_status,
       m.started_at,
       m.finished_at AS applied_at,
       m.rolled_back_at,
       m.checksum AS recorded_checksum,
       e.expected_sha256 AS repository_checksum,
       CASE
         WHEN m.migration_name IS NULL THEN NULL
         ELSE lower(m.checksum) = e.expected_sha256
       END AS checksum_matches_repository
FROM expected AS e
LEFT JOIN public."_prisma_migrations" AS m
  ON m.migration_name = e.migration_name
ORDER BY e.migration_name, m.started_at;

-- Expected Stage 4 columns, derived from the three SQL migrations and Prisma model definitions.
WITH expected(table_name, column_name, expected_type, expected_nullable, expected_default) AS (
  VALUES
    ('WeeklyProductionPlan',    'hasOverload',          'boolean',                   'NO',  'false'),
    ('WeeklyProductionPlanDay', 's1NormalMinutes',      'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's1OvertimeMinutes',    'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's1NormalSpareMinutes', 'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's1OvertimeSpareMinutes','integer',                  'YES', NULL),
    ('WeeklyProductionPlanDay', 's1TotalSpareMinutes',  'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's2NormalMinutes',      'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's2OvertimeMinutes',    'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's2NormalSpareMinutes', 'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 's2OvertimeSpareMinutes','integer',                  'YES', NULL),
    ('WeeklyProductionPlanDay', 's2TotalSpareMinutes',  'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 'overloadMinutes',      'integer',                   'YES', NULL),
    ('WeeklyProductionPlanDay', 'backlogPcs',           'integer',                   'YES',  '0'),
    ('WeeklyProductionPlan',    'approvalReason',       'text',                      'YES', NULL),
    ('WeeklyProductionPlan',    'approvedAt',           'timestamp without time zone','YES',NULL),
    ('WeeklyProductionPlan',    'approvedById',         'text',                      'YES', NULL),
    ('WeeklyProductionPlan',    'approvedByName',       'text',                      'YES', NULL),
    ('WeeklyProductionPlan',    'approvedOverload',     'boolean',                   'YES', NULL)
)
SELECT e.table_name,
       e.column_name,
       e.expected_type,
       e.expected_nullable,
       e.expected_default,
       c.data_type AS actual_type,
       c.udt_name AS actual_udt_name,
       c.is_nullable AS actual_nullable,
       c.column_default AS actual_default,
       c.datetime_precision AS actual_datetime_precision,
       CASE WHEN c.column_name IS NULL THEN 'missing'
            WHEN c.data_type = e.expected_type
             AND c.is_nullable = e.expected_nullable
             AND COALESCE(trim(c.column_default), '') = COALESCE(e.expected_default, '')
             AND (e.column_name <> 'approvedAt' OR c.datetime_precision = 3)
            THEN 'matches_expected'
            ELSE 'definition_differs'
       END AS comparison
FROM expected AS e
LEFT JOIN information_schema.columns AS c
  ON c.table_schema = 'public'
 AND c.table_name = e.table_name
 AND c.column_name = e.column_name
ORDER BY e.table_name, e.column_name;

-- QueueItem.no is in Prisma as Int with no default. Its actual state is reported separately.
SELECT c.table_schema,
       c.table_name,
       c.column_name,
       c.data_type AS actual_type,
       c.udt_name AS actual_udt_name,
       c.is_nullable AS actual_nullable,
       c.column_default AS actual_default
FROM information_schema.columns AS c
WHERE c.table_schema = 'public'
  AND c.table_name = 'QueueItem'
  AND c.column_name = 'no';

-- Index definitions and validity on affected tables; includes indexes on QueueItem.no.
SELECT t.relname AS table_name,
       i.relname AS index_name,
       x.indisprimary AS is_primary,
       x.indisunique AS is_unique,
       x.indisvalid AS is_valid,
       pg_get_indexdef(x.indexrelid) AS index_definition
FROM pg_index AS x
JOIN pg_class AS t ON t.oid = x.indrelid
JOIN pg_class AS i ON i.oid = x.indexrelid
JOIN pg_namespace AS n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname IN ('WeeklyProductionPlan', 'WeeklyProductionPlanDay', 'QueueItem')
ORDER BY t.relname, i.relname;

-- Constraints on affected tables. Indexes are reported above because indexes are not constraints.
SELECT t.relname AS table_name,
       c.conname AS constraint_name,
       c.contype AS constraint_type,
       c.convalidated AS is_validated,
       pg_get_constraintdef(c.oid, true) AS constraint_definition
FROM pg_constraint AS c
JOIN pg_class AS t ON t.oid = c.conrelid
JOIN pg_namespace AS n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname IN ('WeeklyProductionPlan', 'WeeklyProductionPlanDay', 'QueueItem')
ORDER BY t.relname, c.conname;

-- Queue number, duplicate check, and sequence ownership. No sequence is advanced.
SELECT count(*) AS queue_item_rows,
       max("no") AS max_no,
       count(*) FILTER (WHERE "no" IS NULL) AS null_no_rows,
       count(*) - count(DISTINCT "no") AS duplicate_no_excess_rows
FROM public."QueueItem";

SELECT seq_ns.nspname AS sequence_schema,
       seq.relname AS sequence_name,
       pg_get_userbyid(seq.relowner) AS sequence_owner,
       dep.deptype AS ownership_dependency_type,
       table_ns.nspname AS owned_table_schema,
       tbl.relname AS owned_table,
       att.attname AS owned_column,
       ps.seqstart AS start_value,
       ps.seqincrement AS increment_by,
       ps.seqmax AS maximum_value,
       ps.seqmin AS minimum_value,
       ps.seqcache AS cache_size,
       ps.seqcycle AS cycles
FROM pg_class AS seq
JOIN pg_namespace AS seq_ns ON seq_ns.oid = seq.relnamespace
JOIN pg_sequence AS ps ON ps.seqrelid = seq.oid
LEFT JOIN pg_depend AS dep
  ON dep.classid = 'pg_class'::regclass
 AND dep.objid = seq.oid
 AND dep.refclassid = 'pg_class'::regclass
 AND dep.deptype IN ('a', 'i')
LEFT JOIN pg_class AS tbl ON tbl.oid = dep.refobjid
LEFT JOIN pg_namespace AS table_ns ON table_ns.oid = tbl.relnamespace
LEFT JOIN pg_attribute AS att
  ON att.attrelid = tbl.oid
 AND att.attnum = dep.refobjsubid
WHERE seq_ns.nspname = 'public'
  AND seq.relkind = 'S'
  AND (seq.relname = 'QueueItem_no_seq'
       OR (table_ns.nspname = 'public' AND tbl.relname = 'QueueItem' AND att.attname = 'no'))
ORDER BY seq.relname;

-- Read the sequence relation state only if the migration-named sequence exists.
-- Candidate is derived without nextval(); cached values can make actual nextval opaque.
SELECT format(
         'SELECT %L::text AS sequence_name, last_value, is_called, %s::bigint AS increment_by, %s::bigint AS cache_size, CASE WHEN is_called THEN last_value + %s::bigint ELSE last_value END AS nominal_next_value_candidate FROM %I.%I',
         seq.relname, ps.seqincrement, ps.seqcache, ps.seqincrement, seq_ns.nspname, seq.relname
       )
FROM pg_class AS seq
JOIN pg_namespace AS seq_ns ON seq_ns.oid = seq.relnamespace
JOIN pg_sequence AS ps ON ps.seqrelid = seq.oid
WHERE seq_ns.nspname = 'public'
  AND seq.relname = 'QueueItem_no_seq'
  AND seq.relkind = 'S'
\gexec

COMMIT;
