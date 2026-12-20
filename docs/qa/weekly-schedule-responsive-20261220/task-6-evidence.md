# Task 6 — Browser evidence

## Scope

- Vite: `127.0.0.1:5175`; QA mock: `127.0.0.1:4401`.
- Fixtures used `WPC_QA_RESPONSIVE_FIXTURE=1`; `WPC_QA_TOPBAR_LINE=Robot H`.
- Mock data is UI-only. No database, Master Data, stock, queue, or live gate writes occurred.

## Viewport checks

List and detail pages had no document-level horizontal overflow at 1440, 1280, 1024, 900, 768, 375, or 320 px.

- List widths: `scrollWidth === clientWidth` at every checked size.
- At 375 and 320 px, list showed WPP number, status, and actions. Detail/edit/cancel buttons measured 44 × 44 px.
- Desktop list retained all eight columns. Narrow list retained three: Nomor WPP, Status, and Aksi.
- Shift cards used two columns at 1440 and 1280 px. They stacked at 1024, 900, 768, 375, and 320 px.
- Card gap stayed 14 px. Card padding stayed 20 px above 560 px and 16 px at 375/320 px.
- Five date tabs fit at 1440 px. Six date tabs also fit in each 589 px date bar.
- At 375 px, shift table wrapper measured 319 × 480 px. At 320 px, it measured 264 × 480 px.
- Sticky first-column header and row label stayed at x=28 px after 100 px horizontal scroll. Next column moved left.
- Document `scrollWidth` matched `clientWidth` at both narrow sizes.

## Interaction checks

- Main detail tab list had one tab stop. ArrowLeft moved focus without activation; Enter selected the tab.
- Active panel `aria-labelledby` matched selected tab ID.
- Focus on conditional “Riwayat Alokasi” moved to “Qty Collect” when SPA navigation removed that tab; one tab stop remained.
- S1 date selection did not change S2 selection.
- Filtering `5220AU50` kept Assy Line 1 subtotal at `1,67 jam`. A no-match query showed the empty state.
- Six-date fixture showed six tabs. Empty-date fixture showed “Tidak ada alokasi di shift ini” and zero table rows.
- Topbar line was Robot H while `QA-WP-0001` remained the Robot G plan.
- List fixture returned 53 plans across three pages. Page 1 showed 20 rows; page 2 showed 20.
- Draft cancel opened confirmation; Escape closed it without mutation. Draft edit opened the edit route.
- Leader token received the expected access-denied page.
- Picker fixture exposed 53 candidates. Cross-page selection retained 50 + 3; empty results and Escape focus return passed.
- History tab opened and displayed plan metadata. The future Task 3 history endpoint is not part of this mock.

## Focus and text scale

- Before the fix, focused search input overlapped sticky topbar: topbar bottom 110 px, input top 27 px.
- After the 132 px focus scroll margin, input top was 132 px and topbar bottom 110 px.
- At simulated 200% text, topbar bottom was 116 px and focused input top was 214 px. No overlap or page overflow.
- Text scaling doubled computed font sizes in DevTools. Native browser zoom shortcut did not change zoom, so native 200% zoom remains unverified.
- Simulated 200% text at 375 and 320 px kept list document width equal to viewport width.
- Stage 4 persistence gate stayed closed. Conditional gated-tab removal was not exercised in the browser.

## Mock-only 404s

The mock returned 404 for unrelated shell requests: `/api/production/requests`, `/api/production/queue`, `/api/report/completed-boxes`, `/api/production/audit`, `/api/scan/events`, and `/api/master/shifts`.

## Screenshots

Evidence files are in this directory:

- List: `list-*.png`
- Form and picker: `form-*.png`, `picker-*.png`
- Detail: `detail-*.png`, including 5-date, 6-date, empty-date, and simulated 200% focus views
