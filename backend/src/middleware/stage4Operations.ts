import type { RequestHandler, Response } from 'express'

// These blockers can change only when the corresponding rules are approved and implemented.
// A-02 (2026-12-17, user-approved): no buffer formula for initial implementation; use existing stock transactions only.
// Not a readiness blocker. Do not add buffer calculation or alter StockItem/Ledger flows.
// A-06 (2026-12-17, user-approved): productionDate = collectDate (no working-day offset). ProductionCalendar still defines working days/load leveling.
// A-08 (2026-12-17, user-approved): cycle time treated as effective; use quantity * cycleTimeSeconds directly (no 0.85 factor, no double correction).
const businessBlockers: string[] = []

export function stage4ReadinessBlockers(technicalBlockers: readonly string[] = []): string[] {
  return [...businessBlockers, ...technicalBlockers]
}

export function sendStage4NotReady(res: Response, blockers: string[]) {
  return res.status(409).json({
    code: 'STAGE4_NOT_READY',
    message: 'Stage 4 belum siap operasional.',
    blockers,
  })
}

export function requestsStage4Overwrite(query: { persistOverwrite?: unknown }): boolean {
  return query.persistOverwrite === '1' || query.persistOverwrite === 'true'
}

export function requestsStage4Persistence(query: { persist?: unknown; persistOverwrite?: unknown }): boolean {
  return query.persist === '1' || query.persist === 'true' || requestsStage4Overwrite(query)
}

export const requireStage4Operations: RequestHandler = (_req, res, next) => {
  if (process.env.STAGE4_OPERATIONS_ENABLED !== 'true') {
    res.status(423).json({
      code: 'STAGE4_OPERATIONS_DISABLED',
      message: 'Operasi Stage 4 belum diaktifkan.',
    })
    return
  }
  const blockers = stage4ReadinessBlockers()
  if (blockers.length > 0) {
    sendStage4NotReady(res, blockers)
    return
  }
  next()
}

export const guardStage4Calculation: RequestHandler = (req, res, next) => {
  if (requestsStage4Persistence(req.query)) {
    return requireStage4Operations(req, res, next)
  }
  next()
}
