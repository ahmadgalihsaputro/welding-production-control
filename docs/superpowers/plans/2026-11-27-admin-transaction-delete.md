# Admin Transaction Delete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transaction Report membaca ledger nyata dan admin bisa menghapus transaksi trial dengan pembatalan stok dan jejak AuditLog.

**Architecture:** Helper murni menghitung pembalikan stok. Service melakukan penghapusan, penyesuaian saldo, dan audit log lewat client Prisma yang bisa diuji. Route Express membungkus service dengan izin admin. Frontend mengganti data mock dengan API dan memakai `<dialog>` native.

**Tech Stack:** Node.js 24, Express, Prisma, PostgreSQL `public`, React, TypeScript, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-27-admin-transaction-delete-design.md`

## Global Constraints

- Database: `postgresql://postgres:123456@localhost:5432/wpc?schema=public`.
- Backend aktif: `http://127.0.0.1:4000/api`. Frontend aktif: `http://127.0.0.1:5173/`.
- TDD wajib: test gagal dulu, lalu implementasi minimal.
- Dilarang pakai schema `wpc_audit`, port `4100`, port `5273`, worktree/branch trial, atau skrip probe temp baru.
- Dilarang push atau upload ke GitHub. Commit lokal boleh.
- Endpoint hapus hanya untuk `role = 'admin'`.
- Verifikasi tidak boleh menghapus data live.

## Review Focus

- Role `leader` memanggil endpoint hapus: harus `403`.
- Deletion yang membuat stok negatif: harus `400` tanpa perubahan apa pun.
- Ledger setelah baris dihapus: `balance` tetap konsisten.
- Dialog konfirmasi: fokus awal di **Batal**, Esc closes, tanpa `role="dialog"` buatan.
- Transaction Report tidak boleh lagi mengimpor `transactionRows`.

---

### Task 1: Ledger deletion service

**Files:**
- Create: `backend/src/lib/ledgerDeletion.ts`
- Test: `backend/tests/ledgerDeletion.test.ts`

**Interfaces:**
- Consumes: `stockStatus` dari `backend/src/lib/stock.ts`.
- Produces: `planLedgerDeletion(entry, stock)` dan `deleteLedgerTransaction(client, id, actorName)`.

- [ ] **Step 1: Write failing behavior tests**

Test file must include:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
const { planLedgerDeletion, deleteLedgerTransaction } = await import('../src/lib/ledgerDeletion.js')

test('planLedgerDeletion reverses a positive ledger row', () => {
  assert.deepEqual(
    planLedgerDeletion(
      { id: 'l-1', partNumber: 'P-1', qty: 25 },
      { store: 40, safetyStock: 5, maxStore: 100 },
    ),
    { store: 15, status: 'safe', balanceDelta: -25 },
  )
})

test('deleteLedgerTransaction deletes the row, reverses stock, rebalances later rows, and audits', async () => {
  const calls: Array<{ name: string; args: unknown }> = []
  const entry = { id: 'l-1', partNumber: 'P-1', qty: 25, time: new Date('2026-11-27T01:00:00Z'), createdAt: new Date('2026-11-27T01:00:00Z') }
  const stock = { store: 40, safetyStock: 5, maxStore: 100 }
  const client = {
    ledgerEntry: {
      findUnique: async () => entry,
      delete: async (args: unknown) => calls.push({ name: 'delete', args }),
      updateMany: async (args: unknown) => calls.push({ name: 'rebalance', args }),
    },
    stockItem: {
      findUnique: async () => stock,
      update: async (args: unknown) => calls.push({ name: 'stock', args }),
    },
    auditLog: {
      create: async (args: unknown) => calls.push({ name: 'audit', args }),
    },
  }

  const result = await deleteLedgerTransaction(client as never, 'l-1', 'Admin')
  assert.deepEqual(result, { ok: true, id: 'l-1', partNumber: 'P-1', store: 15 })
  assert.deepEqual(calls.map((call) => call.name), ['delete', 'stock', 'rebalance', 'audit'])
})
```

Also add one test that a negative resulting stock throws `Stok P-1 tidak cukup untuk membatalkan transaksi l-1.` and performs no delete, update, rebalance, or audit calls.

- [ ] **Step 2: Run tests to verify RED**

Run from `backend`: `npx --no-install tsx --test tests/ledgerDeletion.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the module**

`planLedgerDeletion(entry, stock)` computes `store - entry.qty`, rejects negative result with `Stok ${entry.partNumber} tidak cukup untuk membatalkan transaksi ${entry.id}.`, then returns `{ store, status: stockStatus(...), balanceDelta: -entry.qty }`.

`deleteLedgerTransaction(client, id, actorName)`:

- Find entry; throw `LedgerDeletionError` with status `404` and message `Transaksi tidak ditemukan.` when absent.
- Find stock; call planner.
- Delete the entry.
- Update `StockItem` with new `store` and `status`.
- `updateMany` later ledger rows for the same part number with `balance: { decrement: entry.qty }`; later means `time` greater than `entry.time`, or equal `time` with `createdAt` greater than `entry.createdAt`.
- Create `AuditLog` with `title: 'Delete transaction l-1'`, detail containing part number, qty, and actor name, `type: 'transaction-delete'`.
- Return `{ ok: true, id, partNumber, store }`.

- [ ] **Step 4: Run tests to verify GREEN**

Run from `backend`: `npx --no-install tsx --test tests/ledgerDeletion.test.ts`
Expected: PASS, all tests, 0 failures.

- [ ] **Step 5: Commit**

`git add backend/src/lib/ledgerDeletion.ts backend/tests/ledgerDeletion.test.ts`
`git commit -m "feat: add ledger deletion service"`

---

### Task 2: Admin-only delete route

**Files:**
- Modify: `backend/src/routes/report.ts`
- Test: `backend/tests/transactionDeleteRoute.test.ts`

**Interfaces:**
- Consumes: `deleteLedgerTransaction` dan `LedgerDeletionError` from Task 1.
- Produces: `DELETE /api/report/transactions/:id`, admin only.

- [ ] **Step 1: Write failing wiring test**

```ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const source = readFileSync(new URL('../src/routes/report.ts', import.meta.url), 'utf8')

test('transaction delete route is registered for admin only', () => {
  assert.ok(source.includes("router.delete('/transactions/:id', requireRole('admin')"))
  assert.ok(source.includes('deleteLedgerTransaction'))
})
```

Ruling: this is a route-wiring characterization test, not a behavior test. Real authorization is checked by the live `403` smoke in Task 4.

- [ ] **Step 2: Run tests to verify RED**

Run from `backend`: `npx --no-install tsx --test tests/transactionDeleteRoute.test.ts`
Expected: FAIL on the first assertion.

- [ ] **Step 3: Implement the route**

Add after `GET /transactions`:

- `router.delete('/transactions/:id', requireRole('admin'), handler)`.
- Call `deleteLedgerTransaction(prisma, String(req.params.id), req.user!.name)`.
- Convert `LedgerDeletionError` to `res.status(error.status).json({ message: error.message })`; other errors go to `next(error)`.
- Return `res.json(result)`.

- [ ] **Step 4: Run tests to verify GREEN**

Run from `backend`: `npx --no-install tsx --test tests/transactionDeleteRoute.test.ts`
Expected: PASS, 1 test, 0 failures.

- [ ] **Step 5: Commit**

`git add backend/src/routes/report.ts backend/tests/transactionDeleteRoute.test.ts`
`git commit -m "feat: expose admin ledger delete endpoint"`

---

### Task 3: DB-backed report page with admin confirmation

**Files:**
- Modify: `frontend/src/lib/inventoryApi.ts`
- Modify: `frontend/src/pages/reports/TransactionReportPage.tsx`
- Test: `frontend/tests/transactionReportDelete.test.ts`

**Interfaces:**
- Consumes: `api.delete` from `frontend/src/lib/api.ts`, `useAuth` from `AuthContext`, `.confirm-dialog` styles from `frontend/src/styles/components.css`.
- Produces: `deleteLedgerEntry(id)` and an admin-only delete control in Transaction Report.

- [ ] **Step 1: Write failing tests**

Include one behavior test for the client:

```ts
test('deleteLedgerEntry calls the admin delete endpoint', async () => {
  const { deleteLedgerEntry } = await import('../src/lib/inventoryApi.js')
  const { api } = await import('../src/lib/api.js')
  const original = api.delete
  let path = ''
  api.delete = async (value: string) => {
    path = value
    return { ok: true, id: 'l-1', partNumber: 'P-1', store: 15 }
  }
  await deleteLedgerEntry('l-1')
  api.delete = original
  assert.equal(path, '/report/transactions/l-1')
})
```

Add page characterization tests: no `transactionRows`, use `listLedger()` and `LedgerEntryRecord`, gate delete on `user?.role === 'admin'`, use `<dialog className="confirm-dialog">`, `showModal()`, `aria-labelledby`, `autofocus`, no `role="dialog"`, no `aria-modal`.

Ruling: no DOM runner is installed in this repo; page tests follow existing source-characterization convention.

- [ ] **Step 2: Run tests to verify RED**

Run from `frontend`: `../backend/node_modules/.bin/tsx --test tests/transactionReportDelete.test.ts`
Expected: FAIL because `deleteLedgerEntry` does not exist.

- [ ] **Step 3: Implement the API client**

Add `deleteLedgerEntry(id: string)` to `frontend/src/lib/inventoryApi.ts`. It calls `api.delete('/report/transactions/${encodeURIComponent(id)}')` and returns `{ ok, id, partNumber, store }`.

- [ ] **Step 4: Implement the page**

Rewrite `TransactionReportPage.tsx` to use `listLedger`, `LedgerEntryRecord`, `useAuth`, and `deleteLedgerEntry`. Remove `transactionRows` and `TransactionRow`.

UI behavior:

- Keep date/type/search filters, but derive KPI values from ledger rows.
- Render delete button only when `user?.role === 'admin'`.
- Store pending row in state and open `dialogRef.current?.showModal()`.
- Dialog uses class `confirm-dialog`, `aria-labelledby`, an `h2` title, and `<form method="dialog">`.
- Put `autofocus` on **Batal** and `value="delete"` on **Hapus**.
- In `close`, read `dialog.returnValue`, reset it to `''`, and call delete only for `'delete'`.
- After success, reload rows. On failure, show `describeApiError`.

- [ ] **Step 5: Run tests to verify GREEN**

Run from `frontend`: `../backend/node_modules/.bin/tsx --test tests/transactionReportDelete.test.ts`
Expected: PASS, all tests, 0 failures.

- [ ] **Step 6: Commit**

`git add frontend/src/lib/inventoryApi.ts frontend/src/pages/reports/TransactionReportPage.tsx frontend/tests/transactionReportDelete.test.ts`
`git commit -m "feat: wire transaction report to live ledger with admin delete"`

---

### Task 4: Full verification

**Files:** none

- [ ] **Step 1: Run backend suite**

Run from `backend` with `DATABASE_URL=postgresql://postgres:123456@localhost:5432/wpc?schema=public`: `npx --no-install tsx --test tests/*.test.ts`
Expected: all tests pass, 0 failures.

- [ ] **Step 2: Run frontend suite**

Run from `frontend`: `../backend/node_modules/.bin/tsx --test tests/*.test.ts`
Expected: all tests pass, 0 failures.

- [ ] **Step 3: Run typecheck and build**

Run from `frontend`: `npm run typecheck` then `npm run build`.
Expected: both exit 0.

- [ ] **Step 4: Check live authorization without mutation**

Using a signed leader token, send `DELETE /api/report/transactions/l-1`.
Expected: `403`, no DB mutation because `requireRole` runs first.

- [ ] **Step 5: Check whitespace and status**

Run from repo root: `git diff --check` and `git status --porcelain`.
Expected: no whitespace errors; no untracked trial artifacts.
