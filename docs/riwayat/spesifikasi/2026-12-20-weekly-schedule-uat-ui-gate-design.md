# Weekly Schedule UAT UI Gate Design

## Intent

Enable end-to-end browser verification of draft, history, preview, schedule confirmation, and queue visibility without opening the production UI gate.

## Approaches

- **Explicit UAT mode (selected):** the UI gate opens only when Vite mode is `uat` and `VITE_WPC_UAT_STAGE4=true`. Normal and production modes remain closed.
- **Vite-only transform:** replace the hardcoded gate during UAT builds. This leaves the component unchanged but couples configuration to source text.
- **No UI gate change:** verify read-only screens only. This leaves schedule confirmation untested and does not meet Task 8.

## Design

Replace the hardcoded `false` with one strict mode-and-flag check. Keep the backend UAT runtime responsible for verifying the exact isolated database before enabling its operational gate. Route the built frontend preview API proxy only to that UAT backend.

## Constraints and non-goals

- Do not enable the gate in default, development, or production builds.
- Do not change production backend activation behavior.
- Do not touch live databases, printers, stock, or operational gates.
- Use the approved loopback database and printer stub only.
- No dependency or schema changes.

## Verification

Test the gate closed by default and in production mode, and open only for explicit UAT mode plus flag. Build both default and UAT modes, then run browser UAT against the verified loopback backend.
