# WPC Database Master Data Audit Report
**Date:** 2026-12-04  
**Database:** `postgresql://postgres:123456@localhost:5432/wpc?schema=public`  
**Mode:** Dry-run (read-only)

---

## 1. Current State Summary

| Table | Count |
|-------|-------|
| ProductionPart | 14 |
| StockItem | 31 (14 linked, 17 orphan) |
| KanbanPartConfig | 2 |
| BOM Component | 55 |
| Routing | 5 |
| ScheduleItem | 5 |
| QueueItem | 14 (2 parts) |
| CompletedBox | 2 |
| LedgerEntry | 12 |
| ProductionShiftRecord | 0 |
| NGShiftRecord | 0 |

---

## 2. Issues Identified

### 2.1 Missing KanbanPartConfig (12 of 14 ProductionParts)
Only 2 parts have kanban config:
- 5220BA42 (RN, qty=39)
- 75114W000P (RNE, qty=35)

**Missing for:** 50120W000P, 50162B000P, 5220AU50, 5220AU52, 5220BA53, 5220K814, 5220K826, 5220K836, 75110B000P, 75110C000P, 75130C000P, 751B8W000P

All 14 ProductionParts have `packaging` and `maxStore` set — ready for kanban.

### 2.2 Missing Routing (9 of 14)
**Existing:** 5220AU50, 5220BA42, 75110B000P, 75110C000P, 75114W000P  
**Missing:** 50120W000P, 50162B000P, 5220AU52, 5220BA53, 5220K814, 5220K826, 5220K836, 75130C000P, 751B8W000P

### 2.3 Missing ScheduleItem (9 of 14)
Same list as missing Routing. Only 5 parts scheduled.

### 2.4 Orphan StockItems (17) — No ProductionPart Link
These exist as BOM leaf components but have no ProductionPart entry.

| PartNumber | Category | Packaging | Store | BOM Parent(s) |
|------------|----------|-----------|-------|---------------|
| 5220K816 | Press Part | 50 | 100 | 5220K814 |
| 50162E060P | Press Part | 90 | 180 | 50162B000P |
| 5220AU54 | Press Part | 40 | 80 | 5220AU52 |
| 5220K810 | Press Part | 50 | 100 | 5220AU52, 751B8W000P |
| 5220K828 | Press Part | 30 | 60 | 5220K826 |
| 5220BA54 | Press Part | 40 | 80 | 5220BA53 |
| 5220K837 | Press Part | 40 | 80 | 5220K836 |
| 75134C000P | Press Part | 20 | 40 | 75130C000P |
| 751C4W010P | Press Part | 30 | 60 | 751B8W000P |
| 50122W000P | Press Part | 50 | 100 | 50120W000P |
| 4650C745 | Child Part | 300 | 300 | 5220AU50, 5220BA42, 75110B000P, 75110C000P, 75114W000P |
| MF198036 | Bolt/Nut | 2500 | 2500 | 5220K814, 50120W000P |
| MF927320 | Bolt/Nut | 3200 | 3200 | 5220K814, 50162B000P, 50120W000P |
| MF927420 | Bolt/Nut | 3200 | 3200 | 5220K814, 5220K836, 50120W000P |
| MF927522 | Bolt/Nut | 800 | 800 | 5220AU52, 751B8W000P |
| MF927550 | Bolt/Nut | 900 | 900 | 5220BA53, 75130C000P |
| MU000366 | Bolt/Nut | 250 | 250 | 5220K826 |

All have `packaging` and `store` populated. `minStock` and `quantity` are null.

### 2.5 StockItem Not in BOM Components (5) — Top-Level Assy
These are finished goods, correctly NOT used as components:
- 5220AU50, 5220BA42, 75110B000P, 75110C000P, 75114W000P

### 2.6 No Duplicates
Case-insensitive check: **zero duplicates** in ProductionPart or StockItem.

### 2.7 Referential Integrity OK
- QueueItem (2 parts) → all in ProductionPart ✓
- CompletedBox → all in ProductionPart ✓
- LedgerEntry → all in ProductionPart ✓
- KanbanPartConfig → all in ProductionPart ✓
- Routing → all in ProductionPart ✓

---

## 3. Proposed Fixes (Dry-Run)

### Fix 1: Create 12 Missing KanbanPartConfig
For each ProductionPart without kanban:
- `partNumber` = ProductionPart.partNumber
- `model` = "RN" for 5220xx, "RNE" for 751xx (match existing pattern)
- `quantity` = ProductionPart.packaging
- `storeLocation` = "R-G/A/01"
- `kanbanType` = "Reguler"
- `nextProcess` = "Inspection"
- `printerId` = null

### Fix 2: Create 9 Missing Routing
Need process steps per part. Seed data has routings for 5 parts. Can derive from:
- Similar parts by process (SS.H, SS.M, SPW.1, SS.G, SS.D, RB.G)
- Or create minimal 1-step routing referencing the part's own process

### Fix 3: Create 9 Missing ScheduleItem
For each missing part:
- `partNumber` = ProductionPart.partNumber
- `model` = derived from part prefix
- `targetQty` = ProductionPart.maxStore (or packaging * 4)
- `line` = ProductionPart.line
- `status` = "pending"

### Fix 4: Create 17 ProductionPart for Orphan StockItems
New ProductionPart entries:

| PartNumber | Type | Line | Process | Packaging | MaxStore | CycleTime | Status |
|------------|------|------|---------|-----------|----------|-----------|--------|
| 5220K816 | Press_Part | Robot G | SS.H | 50 | 100 | 5 | active |
| 50162E060P | Press_Part | Robot G | SS.M | 90 | 180 | 5 | active |
| 5220AU54 | Press_Part | Robot G | SPW.1 | 40 | 80 | 5 | active |
| 5220K810 | Press_Part | Robot G | SPW.1 | 50 | 100 | 5 | active |
| 5220K828 | Press_Part | Robot G | SS.G | 30 | 60 | 5 | active |
| 5220BA54 | Press_Part | Robot G | SS.D | 40 | 80 | 5 | active |
| 5220K837 | Press_Part | Robot G | SS.D | 40 | 80 | 5 | active |
| 75134C000P | Press_Part | Robot G | SS.D | 20 | 40 | 5 | active |
| 751C4W010P | Press_Part | Robot G | SPW.1 | 30 | 60 | 5 | active |
| 50122W000P | Press_Part | Robot G | SS.H | 50 | 100 | 5 | active |
| 4650C745 | Child_Part | Robot G | RB.G | 300 | 300 | 5 | active |
| MF198036 | Bolt | Robot G | Common | 2500 | 2500 | 1 | active |
| MF927320 | Bolt | Robot G | Common | 3200 | 3200 | 1 | active |
| MF927420 | Bolt | Robot G | Common | 3200 | 3200 | 1 | active |
| MF927522 | Nut | Robot G | Common | 800 | 800 | 1 | active |
| MF927550 | Nut | Robot G | Common | 900 | 900 | 1 | active |
| MU000366 | Nut | Robot G | Common | 250 | 250 | 1 | active |

Types mapped: Press Part→Press_Part, Child Part→Child_Part, Bolt/Nut→Bolt or Nut (by part number pattern MF*=Bolt, MU*=Nut).

### Fix 5: Link Orphan StockItems to New ProductionPart
Update each orphan StockItem's `productionPart` relation to point to the newly created ProductionPart (same partNumber).

---

## 4. Execution Plan

1. **Backup** → pg_dump current public schema
2. **Create 17 ProductionPart** (Fix 4)
3. **Link 17 StockItems** to new ProductionPart (Fix 5)
4. **Create 12 KanbanPartConfig** (Fix 1)
5. **Create 9 Routing** (Fix 2)
6. **Create 9 ScheduleItem** (Fix 3)
7. **Verify** counts and referential integrity

---

## 5. Risk Assessment

| Risk | Mitigation |
|------|------------|
| Wrong PartCategory enum value | Use exact Prisma enum: `Assy`, `Sub_Assy`, `Press_Part`, `Child_Part`, `Bolt`, `Nut` |
| Routing steps unknown | Start with minimal 1-step routing; can refine later |
| Model prefix logic for kanban | Match existing: 5220xx=RN, 751xx=RNE |
| schedule targetQty | Use maxStore as conservative default |
| Bolt vs Nut classification | MF*=Bolt, MU*=Nut by convention |

---

## 6. Files Generated
- `backend/audit-db.ts` — basic counts
- `backend/audit-details.ts` — cross-table gaps
- `backend/audit-bom.ts` — BOM/queue/ledger integrity
- `backend/audit-stock-linked.ts` — StockItem linkage detail
- `backend/audit-bom-full.ts` — full BOM tree
- `backend/audit-final.ts` — consolidated detail
- `backend/AUDIT_REPORT.md` — this report

---

**Ready for approval to apply fixes.** Run `npx tsx backend/apply-fixes.ts` after review.