# Toast Visual Consistency Implementation Plan

> **For agentic workers:** Implement this plan inline, task by task. Keep each test-first step in order.

**Goal:** Align all toast visuals with the confirmation dialog while preserving existing behavior.

**Architecture:** Reuse the existing glass surface classes and semantic design tokens. Keep the shared toast component, tone colors, placement, duration, and dismiss behavior unchanged.

**Tech Stack:** React 18, TypeScript, CSS, Node.js test runner.

**Spec:** `docs/riwayat/spesifikasi/2026-12-22-toast-visual-consistency.md`

## Global Constraints

- Apply the visual style to success, error, warning, and info toasts.
- Preserve top-right placement, default duration of 3 seconds, close button, and accessibility announcement.
- Do not change message text, cancellation workflow, dismissal behavior, or dependencies.
- Keep tone colors and icons distinct.

## Review Focus

- All four tones share the glass surface while retaining their status marker.
- Light and dark themes use existing surface and text tokens.
- Long messages remain readable in the current narrow toast width.
- Placement and default 3-second dismissal remain unchanged.
- Reduced-motion and keyboard-dismiss behavior remain intact.

---

### Task 1: Align shared toast styling

**Files:**
- Modify: `frontend/src/components/ui/Toast.tsx`
- Modify: `frontend/src/styles/components.css`
- Test: `frontend/tests/toastVisualConsistency.test.ts`

**Interfaces:**
- Consumes: Existing `.glass`, `.glass--strong`, and theme tokens.
- Produces: All `ToastItem` instances use the shared glass surface and compact dialog-aligned typography.

- [x] **Step 1: Write failing UI contract tests**

Test all four tones use the shared glass surface. Assert placement, default duration, accessible region and close label, narrow-message wrapping, and reduced-motion behavior remain present.

- [x] **Step 2: Run the focused test and verify RED**

Run from `frontend/`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/toastVisualConsistency.test.ts`

Expected: The shared glass surface assertion fails before the style change.

- [x] **Step 3: Apply the smallest component and CSS changes**

Use the existing glass classes and tokens. Keep toast size compact; preserve the tone marker, top-right position, 3-second default, and current dismiss flow.

- [x] **Step 4: Run the focused test and verify GREEN**

Run from `frontend/`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/toastVisualConsistency.test.ts`

Expected: All focused assertions pass.

- [x] **Step 5: Verify the frontend**

Run from `frontend/`: `npm test`, `npm run typecheck`, and `npm run build`.

Expected: 392/392 tests pass; typecheck and production build pass.
