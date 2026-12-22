/**
 * DEMO_ONLY fixture for the isolated Stage 4 demo.
 *
 * These cycle times are NOT actual production data. They exist only so the
 * existing Stage 4 allocation algorithm can be demonstrated end to end.
 * Replace this single file when real cycle times are approved.
 */

import { isEligibleAssyPart } from '../modules/weekly-plan/weeklyPlan.js'

export const DEMO_LABEL = 'DEMO DATA — BUKAN DATA AKTUAL PRODUKSI'
export const DEMO_SOURCE = 'DEMO_ONLY'

export interface DemoPart {
  partNumber: string
  model: string
  line: 'Robot G'
  type: 'Assy'
  status: 'active'
  packaging: number
  cycleTimeSeconds: number
  cycleTimeSource: typeof DEMO_SOURCE
}

export const DEMO_PARTS: DemoPart[] = [
  {
    partNumber: '5220AU50',
    model: 'RN',
    line: 'Robot G',
    type: 'Assy',
    status: 'active',
    packaging: 39,
    cycleTimeSeconds: 57,
    cycleTimeSource: DEMO_SOURCE,
  },
  {
    partNumber: '5220BA42',
    model: 'RN',
    line: 'Robot G',
    type: 'Assy',
    status: 'active',
    packaging: 39,
    cycleTimeSeconds: 62,
    cycleTimeSource: DEMO_SOURCE,
  },
  {
    partNumber: '75110B000P',
    model: 'RV',
    line: 'Robot G',
    type: 'Assy',
    status: 'active',
    packaging: 25,
    cycleTimeSeconds: 68,
    cycleTimeSource: DEMO_SOURCE,
  },
  {
    partNumber: '75110C000P',
    model: 'RXMHEV',
    line: 'Robot G',
    type: 'Assy',
    status: 'active',
    packaging: 25,
    cycleTimeSeconds: 74,
    cycleTimeSource: DEMO_SOURCE,
  },
  {
    partNumber: '75114W000P',
    model: 'RNE',
    line: 'Robot G',
    type: 'Assy',
    status: 'active',
    packaging: 35,
    cycleTimeSeconds: 81,
    cycleTimeSource: DEMO_SOURCE,
  },
]

/**
 * Opt-in guard. The demo server refuses to start unless this is explicit,
 * so a normal backend start can never expose demo numbers as production.
 */
export function isDemoEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.WPC_STAGE4_DEMO === '1'
}

export function isDemoEligible(partNumber: string): boolean {
  const part = DEMO_PARTS.find((p) => p.partNumber === partNumber)
  return part ? isEligibleAssyPart(part) : false
}
