# BOM Assy & Sub Assy Unified Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unify BOM Assy and Sub Assy management into a single page with two side-by-side cards while keeping existing functionality intact.

**Architecture:** Use a tabbed or split-view interface where both Assy and Sub_Assy parents are accessible from the same page. Share all data loading and BOM operations between both views.

**Tech Stack:** React, TypeScript, Tailwind CSS, shadcn/ui components, Prisma ORM

## Global Constraints

- BOM Assy functionality must remain unchanged and functional
- No separate menu/page for Sub Assy BOM - use same BomPage.tsx
- Use existing Master Data for part filtering (PartCategory enum: Assy, Sub_Assy, Press_Part, Child_Part, Bolt, Nut)
- All existing validation and data integrity rules from specification apply

## Review Focus

- Assy card should show only Assy type parents with correct component filtering
- Sub Assy card should show only Sub_Assy type parents with correct component filtering  
- BOM operations (add/update/delete) must work for both Assies and Sub_Assies
- Component options should exclude self-references for both types
- UI messaging should reflect the correct parent type being viewed

---

## Database Structure Analysis

The schema already supports both Assy and Sub_Assy as BOM parents:

```prisma
model ProductionPart {
  partNumber  String @id
  type        PartCategory  // Enum: Assy, Sub_Assy, Press_Part, Child_Part, Bolt, Nut
  ...
  bomParents  BomComponent[] @relation("BomComponentParent")
}

model BomComponent {
  parentPartNumber  String
  componentPartNumber String
  quantityPerAssy   Int
  parentPart  ProductionPart @relation("BomComponentParent")
  component   StockItem @relation("BomComponentStock")
}
```

**Conclusion:** No schema migration needed. The current schema already allows any ProductionPart type to be a BOM parent.

---

## File Structure

- **Modify:** `frontend/src/pages/master/BomPage.tsx` - restructure to side-by-side cards
- **No changes required:** `backend/src/routes/master.ts` (already supports any ProductionPart as parent)
- **No changes required:** `backend/prisma/schema.prisma` (already supports both types)
- **No changes required:** `frontend/src/lib/masterApi.ts` (generic API endpoints)

---

## Task 1: Restructure BomPage to Side-by-Side Card Layout

**Files:**
- Modify: `frontend/src/pages/master/BomPage.tsx:65-250` (state management and data loading)
- Modify: `frontend/src/pages/master/BomPage.tsx:307-420` (parent columns and main render)

**Interfaces:**
- Consumes: `listParts()`, `listBom()`, `listStockPolicy()` from masterApi
- Produces: Two card views - one for Assy, one for Sub_Assy

- [ ] **Step 1: Create failing test for new UI structure** (if tests exist, otherwise just implement)

The current structure is a single section with "Daftar part Assy" and a details dialog. Need to change to two cards side-by-side.

- [ ] **Step 2: Refactor BomPage.tsx state management**

Add state for active tab/card type:
```typescript
type BomParentType = 'Assy' | 'Sub_Assy'
const [activeParentType, setActiveParentType] = useState<BomParentType>('Assy')
```

Update part filtering to use the active type:
```typescript
const parentParts = useMemo(
  () => parts.filter((part) => part.type === activeParentType).sort((a, b) => a.partNumber.localeCompare(b.partNumber)),
  [parts, activeParentType]
)
```

- [ ] **Step 3: Restructure UI to two side-by-side cards**

Replace the single "Daftar part Assy" section with two cards:
- Left card: "BOM Assy" (title) showing only Assy parents
- Right card: "BOM Sub Assy" showing only Sub_Assy parents

Use the existing Card component pattern from other pages.

- [ ] **Step 4: Update column headers and labels**

Change hardcoded "Assy" references in column headers and messages to use `activeParentType`:
- Parent columns header: `${activeParentType === 'Assy' ? 'Part Assy' : 'Part Sub Assy'}`
- Confirmation messages: use parent type dynamically
- Add component label in groupLabel function

- [ ] **Step 5: Update component options filtering**

Current code filters out non-Assy types from component options. Need to make this dynamic:
```typescript
const componentOptions = useMemo(() => {
  return [
    ...subAssyParts.map(...) // all non-Assy types
  ].sort(...)
}, [subAssyParts, stockOnlyItems])
```

Actually, the current logic already allows Sub_Assy, Press_Part, Child_Part, Bolt, Nut as components. This is correct for both views.

- [ ] **Step 6: Update component filter validation**

Currently:
```typescript
useEffect(() => {
  if (parentPartNumber && !assyParts.some((part) => part.partNumber === parentPartNumber)) {
    setParentPartNumber('')
  }
}, [assyParts, parentPartNumber])
```

Need to change to validate against activeParentType:
```typescript
useEffect(() => {
  if (parentPartNumber && !parentParts.some((part) => part.partNumber === parentPartNumber)) {
    setParentPartNumber('')
  }
}, [parentParts, parentPartNumber])
```

- [ ] **Step 7: Update all hardcoded "Assy" references in messages**

- Step labels and placeholders should use `${activeParentType}` dynamically
- "Pilih part Assy untuk melihat..." messages need to be dynamic based on selected tab

- [ ] **Step 8: Verify both views work independently**

Test switching between Assy and Sub_Assy cards, ensuring:
- Correct parent parts are shown
- BOM dialogs work for both types
- Component filtering works correctly
- Add/update/delete operations work

- [ ] **Step 9: Test the implementation**

Run frontend dev server and manually test:
1. Navigate to /master/bom
2. Verify two cards appear side-by-side
3. Click "BOM Assy" - should show Assy parents
4. Click "BOM Sub Assy" - should show Sub_Assy parents
5. Open BOM dialog for a parent - should show correct components
6. Add a new component - should work for both parent types
7. Update component quantity - should work for both parent types
8. Delete component - should work for both parent types

---

## Verification Checklist

After implementation, run these verification commands:

```bash
cd C:\Users\HP ENVY\Downloads\BUILD\welding-production-control
npm run build:frontend  # Check no TypeScript errors
npm run lint:frontend   # Check no linting errors
```

Then manually verify:
1. BOM Assy tab shows only Assy parents with correct count
2. BOM Sub Assy tab shows only Sub_Assy parents with correct count
3. Switching tabs preserves selection state properly
4. All CRUD operations work for both parent types
5. Component dropdown includes correct types for both views
6. Self-referencing prevention works for both parent types

---

## Risk Assessment

**Risk:** Breaking existing Assy BOM functionality
**Mitigation:** Test thoroughly after each change, keep Assy functionality as the default view

**Risk:** Confusing UI with two tabs/cards
**Mitigation:** Clear visual separation and active state indication, follow existing card pattern from PartsPage.tsx

**Risk:** Component filtering showing wrong options
**Mitigation:** The current `componentOptions` already includes Sub_Assy, Press_Part, etc. - this is correct for both views as components can be any non-parent type

---

## Implementation Order

1. Update state management for active parent type tab
2. Create the two-card layout structure
3. Update parent part filtering per active tab
4. Update all UI labels and messages to be dynamic
5. Update validation effects to use dynamic parent list
6. Test both views end-to-end