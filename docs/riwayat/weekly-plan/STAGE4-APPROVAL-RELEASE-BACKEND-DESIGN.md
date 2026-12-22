# Stage 4 Backend Design — Approval & Production Release

**Date:** 2026-12-15  
**Status:** Design Complete — Ready for Review  
**Based on:** A-05 (Overload Approval), A-09 (Production Release) — DECISIONS.md

---

## 1. Overload Approval Flow

### Purpose
Allow Admin to formally approve planned overload with explicit reason. Approval does NOT eliminate backlog or guarantee demand fulfillment.

### State Transition
```
WeeklyProductionPlan.status: draft → approved
  (Only when hasOverload = true at persist time)
```

### Data Model Additions (Additive)

```prisma
model WeeklyProductionPlan {
  // ... existing fields ...
  status            String    @default("draft")
  approvedById      String?   // references User.id
  approvedByName    String?   // denormalized for audit
  approvedAt        DateTime? // timestamp
  approvalReason    String?  // mandatory when approving overload
  approvedOverload  Boolean?  // true when overload was approved
}
```

### API Endpoint

`POST /api/weekly-plans/:id/approve`

**Request Body:**
```json
{
  "reason": "Customer urgent request - high priority order"
}
```

**Authorization:** `requireRole('admin')`

**Response:**
```json
{
  "ok": true,
  "plan": {
    "id": "...",
    "status": "approved",
    "approvedByName": "Admin Name",
    "approvedAt": "2026-12-15T10:00:00.000Z",
    "approvalReason": "Customer urgent request...",
    "hasOverload": true,
    "approvedOverload": true
  }
}
```

**Validation Rules:**
- Plan must be in `draft` status
- If `hasOverload = true`, `approvalReason` is REQUIRED
- If `hasOverload = false`, `approvalReason` is OPTIONAL
- Cannot approve a cancelled plan
- Cannot approve if A-02, A-06, A-08 pending (checked via dailyAllocations warnings)

### Transaction Flow
```
1. Lock plan row: WHERE id = ? FOR UPDATE
2. Verify status = 'draft'
3. Verify no active approval blockers:
   - No CYCLE_TIME_MISSING
   - No SHIFT_CONFIG_MISMATCH
   - No CALENDAR_SOURCE warning
   - No NO_ACTIVE_SHIFT
4. If hasOverload AND no approvalReason → 400 Bad Request
5. Update plan:
   - status = 'approved'
   - approvedById, approvedByName, approvedAt, approvalReason
   - approvedOverload = hasOverload (stored for release gate)
6. Create AuditLog entry
7. Commit
```

### Idempotency
- Re-approving same reason = same result (idempotent)
- Different reason → allowed (approval is a new decision log)
- AuditLog stores previous decision, not replaced

---

## 2. Production Release Flow

### Purpose
Convert approved plan allocations into QueueItems for production. Only allocated quantity is released. Backlog remains recorded.

### Release Decision Matrix

| Plan Status | hasOverload | ApprovedOverload | Action |
|-------------|-------------|------------------|--------|
| approved | false | null | ALL days releaseable |
| approved | false | false | ALL days releaseable |
| approved | true | true | Only days with production queued can release |
| draft | — | — | NO release (plan not approved) |
| cancelled | — | — | NO release |

### QueueItem Release Rules

1. **Release Quantity:** `plannedQtyPcs - backlogPcs` for each day
2. **Backlog Preservation:** Backlog `backlogPcs` stays on Day, NOT added to queue
3. **One QueueItem per Kanban:** Even partial kanban = one item (per A-04)
4. **Release Key:** `releaseKey` on Day populated with release batch ID
5. **Idempotency:** Same release = same batch ID; re-run returns same result

### API Endpoint

`POST /api/weekly-plans/:id/release`

**Request Body:**
```json
{
  "releaseReason": "Scheduled production start - Day 1",
  "queuePrefix": "REL-20261215-001"  // optional, system generates if omitted
}
```

**Authorization:** `requireRole('admin')`

**Response:**
```json
{
  "ok": true,
  "releasedDays": 5,
  "createdQueueItems": 28,
  "releaseBatch": "REL-20261215-001",
  "details": [
    {
      "dayId": "...",
      "partNumber": "5220AU50",
      "collectDate": "2026-12-20",
      "productionDate": "2026-12-20",
      "plannedQtyPcs": 139,
      "backlogPcs": 20,
      "releasedQty": 119,
      "status": "success"
    }
  ]
}
```

### Transaction Flow (Per Day)

```
FOR EACH day WHERE plannedQtyPcs > 0:
  1. Lock day row: WHERE id = ? FOR UPDATE
  2. Check releaseKey IS NULL (not yet released)
  3. Check parent plan status = 'approved'
  4. Calculate releaseQty = plannedQtyPcs - backlogPcs
  5. If releaseQty > 0:
     a. Create queueItem with:
        - partNumber, model, type: 'Assy'
        - targetShift: 1 or 2 (from allocation)
        - collectPlanId: link to source (if exists)
        - collectDate: productionDate
        - taken: releaseQty
        - status: 'waiting'
        - priority: 'normal'
     b. Set day.releaseKey = generated batch ID
        day.releasedAt = now()
  6. Else: mark status = 'no-release-needed'

AFTER ALL DAYS COMMIT:
  - Create AuditLog batch entry
  - Return summary
```

### Idempotency Implementation

Use batch-level idempotency key:

```typescript
const releaseBatch = body.queuePrefix ?? `REL-${day.collectDate}-T${Date.now()}`
const existingRelease = await prisma.weeklyProductionPlanDay.findFirst({
  where: { releaseKey: releaseBatch, plan: { status: 'approved' } }
})
if (existingRelease) {
  // Already released with this batch, return success
  return { ok: true, alreadyReleased: true }
}
```

### Re-release Prevention
- Once `releaseKey` is set, cannot release same day again without `overwrite` flag
- `overwrite` requires new batch ID and creates audit trail

---

## 3. Integration with QueueItem Lifecycle

### Current Flow
```
Collect Scan → ProductionRequest → QueueItem → running → complete
```

### New Release-Enhanced Flow
```
WeeklyPlan (approved) → Release → QueueItem (released)
                                    ↓
                         Production Scan → running → complete
```

### CollectPlan Relationship
- `CollectPlan` continues to track customer collect date
- Released QueueItem carries `collectDate = productionDate`
- `planStatus` on QueueItem: 'planned' (from weekly plan)
- Link via `collectPlanId` when existent, or `null` for pure release

### No Duplicate QueueItem Creation
```
IF Collect scan creates QueueItem during release:
  - Check if collectPlanId already has queueItem
  - If YES, link release to existing (not duplicate)
  - If NO, create new from release
```

---

## 4. Operational Readiness Gate

### Approval Gate
Plan CAN be approved ONLY when:

```
operationalReady = 
  weeklySummary.daysWithMasterDataMissing === 0 &&
  !hasConfigWarnings &&
  !hasShiftConfigMismatch &&
  !usingDefaultCalendar &&
  !hasNoActiveShift
```

### Release Gate
Release CAN execute ONLY when:

```
plan.status === 'approved' &&
!hasUnapprovedOverload  // (approvedOverload = true when overload exists and was approved)
```

---

## 5. Schema Requirements (Additive Only)

### Fields to Add (No Data Loss)

**WeeklyProductionPlan:**
```prisma
approvedById       String?   @unique  // FK to User.id
approvedByName     String?
approvedAt         DateTime?
approvalReason     String?  // max 500 chars
approvedOverload   Boolean? // null = not applicable
```

**WeeklyProductionPlanDay:**
```prisma
releaseKey         String?   @unique  // batch identifier
releasedAt         DateTime?
// Existing backlogPcs, overloadMinutes remain unchanged
```

### Index Requirements
```prisma
@@index([approvedById])
@@index([releaseKey])
@@index([collectDate, targetShift])
```

### No Drop/No Modify
- All existing columns preserved
- All existing data types preserved
- No FK constraints added to existing columns

---

## 6. Audit Trail

### AuditLog Entries

**Approval:**
```
type: 'plan'
title: 'Weekly Production Plan approved'
detail: 'WPP-2026-12-15-ABCD · Admin Name · Overload approved for release'
```

**Release:**
```
type: 'plan'
title: 'Production items released from weekly plan'
detail: 'WPP-2026-12-15-ABCD · Batch REL-20261215-001 · 28 items released'
```

**Rejection:**
```
type: 'plan'
title: 'Release blocked - plan not approved'
detail: 'WPP-2026-12-15-ABCD · Release attempt without approval'
```

---

## 7. Error Handling

### HTTP Status Codes

| Scenario | Status | Message |
|----------|--------|---------|
| Plan not found | 404 | "Weekly production plan not found." |
| Plan not in draft | 400 | "Only draft plans can be approved." |
| Overload without reason | 400 | "Approval reason required for overload plans." |
| Plan not approved | 403 | "Plan must be approved before release." |
| Day already released | 409 | "Day already released. Use release overwrite." |
| No items to release | 200 | "No production items to release." |

### Validation

```typescript
const approveSchema = z.object({
  reason: z.string().min(10).max(500),
})

const releaseSchema = z.object({
  releaseReason: z.string().min(5).max(200),
  queuePrefix: z.string().optional(),
})
```

---

## 8. Test Scenarios

### Approval Tests (Unit + Integration)

| Test | Setup | Expected |
|------|-------|----------|
| Approve with overload, reason provided | hasOverload=true | status='approved', approvedOverload=true |
| Reject overload without reason | hasOverload=true, no reason | 400 error |
| Reject draft already approved | status='approved' | 400 error |
| Reject cancelled plan | status='cancelled' | 400 error |
| Approve normal plan (no overload) | hasOverload=false | status='approved', approvedOverload=null |

### Release Tests

| Test | Setup | Expected |
|------|-------|----------|
| Release approved plan | status='approved', hasOverload=false | QueueItems created |
| Reject unapproved plan | status='draft' | 403 error |
| Reject approved overload | approvedOverload=true | Return details of what's releaseable |
| Idempotent re-release | Same batch | Returns same batch info |
| Backlog preserved | backlogPcs=20 | QueueItem qty = planned - backlog |

### Integration Tests (No DB Write, Unit Only)

| Test | Description |
|------|-------------|
| `calculateShiftBalance` + `approve` + `release` flow | End-to-end calculation chain |
| Single day, no overload | Quick release scenario |
| Multi-day, mixed allocation | Full week release |
| S1 overload with 50 min backlog | Backlog handling |
| A-02/A-06/A-08 blocked | Cannot approve |

---

## 9. Risks to Production Data

### Low Risk (Per Constraints)

| Risk | Mitigation |
|------|------------|
| Approval writes to plan | Write only status fields, additive, reversible via cancellation |
| Release creates QueueItems | Only from approved plans, audit logged, no stock movement |
| Release key collision | UUID-based batch ID, uniqueness constraint |
| Duplicate queue from collect | Collect scan creates different queue; release links or flags |

### No Impact (Per Requirements)

| Item | Reason |
|------|--------|
| Stock levels | Release does NOT affect `StockItem.store` |
| Cycle time | Approval/reject does NOT modify `ProductionPart` |
| CollectPlan | Read-only during this phase |
| LedgerEntry | Not created by approval/release |
| AuditLog | Always append-only |

---

## 10. Implementation Checklist

### Phase 1 — Schema
- [ ] Add approval fields to WeeklyProductionPlan
- [ ] Add release fields to WeeklyProductionPlanDay
- [ ] Add indexes for query performance

### Phase 2 — Service Layer
- [ ] `approveWeeklyPlan(planId, userId, reason)` in `productionPlanning.service.ts`
- [ ] `releasePlanToQueue(planId, userId, releaseReason, batchId?)` in `productionPlanning.service.ts`

### Phase 3 — API Routes
- [ ] `POST /api/weekly-plans/:id/approve` in `routes/weeklyPlan.ts`
- [ ] `POST /api/weekly-plans/:id/release` in `routes/weeklyPlan.ts`

### Phase 4 — Tests
- [ ] Unit tests for approval validation
- [ ] Unit tests for release calculation
- [ ] Idempotency tests
- [ ] Error path tests

### Phase 5 — Documentation
- [ ] Update `DECISIONS.md` with approval/release decisions
- [ ] Add to API documentation

---

## 11. Open Questions (Pending Review)

1. **Queue prefix generation:** System default vs custom? (Design: system generates if omitted)
2. **Release timing:** Immediately or scheduled? (Design: immediate, future enhancement for scheduling)
3. **Approval history:** Multiple versions on plan? (Design: latest decision wins, audit trail preserved)
4. **A-08 effect on release:** Not yet decided, blocks but does not prevent |
5. **A-06 offset on productionDate:** Not yet decided, would require schema change |

---

## 12. References

- `DECISIONS.md` Q-02, A-05, A-09
- `STAGE-1-BUSINESS-RULES.md` §15 (plan structure)
- `backend/src/routes/weeklyPlan.ts` (existing routes)
- `backend/src/services/productionPlanning.service.ts` (calculation)
- `backend/prisma/schema.prisma` (QueueItem, WeeklyProductionPlan)
- `docs/superpowers/weekly-production-planning/STAGE4-READINESS-AUDIT.md`

---

**Document Version:** 1.0  
**Last Updated:** 2026-12-15  
**Next Review:** After business confirmation of A-05, A-09 implementation