import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  DEMO_LABEL,
  DEMO_PARTS,
  DEMO_SOURCE,
  isDemoEligible,
  isDemoEnabled,
} from '../../src/demo/stage4DemoFixture.js'
import {
  calculateDemoDraft,
  parseDemoInput,
} from '../../src/demo/stage4DemoServer.js'

const CYCLE_TIMES: Record<string, number> = {
  '5220AU50': 57,
  '5220BA42': 62,
  '75110B000P': 68,
  '75110C000P': 74,
  '75114W000P': 81,
}

const PACKAGING: Record<string, number> = {
  '5220AU50': 39,
  '5220BA42': 39,
  '75110B000P': 25,
  '75110C000P': 25,
  '75114W000P': 35,
}

describe('Stage 4 demo fixture', () => {
  test('label is the required DEMO warning', () => {
    assert.equal(DEMO_LABEL, 'DEMO DATA — BUKAN DATA AKTUAL PRODUKSI')
    assert.equal(DEMO_SOURCE, 'DEMO_ONLY')
  })

  test('exactly five Robot G Assy parts with the approved dummy cycle times', () => {
    assert.equal(DEMO_PARTS.length, 5)
    assert.deepEqual(
      DEMO_PARTS.map((p) => p.partNumber).sort(),
      Object.keys(CYCLE_TIMES).sort()
    )
    for (const part of DEMO_PARTS) {
      assert.equal(part.cycleTimeSeconds, CYCLE_TIMES[part.partNumber])
      assert.equal(part.packaging, PACKAGING[part.partNumber])
      assert.equal(part.line, 'Robot G')
      assert.equal(part.type, 'Assy')
      assert.equal(part.status, 'active')
      assert.equal(part.cycleTimeSource, 'DEMO_ONLY')
      assert.ok(isDemoEligible(part.partNumber))
    }
  })
})

describe('Stage 4 demo opt-in guard', () => {
  test('disabled unless WPC_STAGE4_DEMO=1', () => {
    assert.equal(isDemoEnabled({}), false)
    assert.equal(isDemoEnabled({ WPC_STAGE4_DEMO: '0' }), false)
    assert.equal(isDemoEnabled({ WPC_STAGE4_DEMO: 'true' }), false)
    assert.equal(isDemoEnabled({ WPC_STAGE4_DEMO: '1' }), true)
  })

  test('demo server has no Prisma or database import', () => {
    const source = readFileSync(
      new URL('../../src/demo/stage4DemoServer.ts', import.meta.url),
      'utf8'
    )
    assert.equal(source.includes('@prisma/client'), false)
    assert.equal(source.includes("lib/prisma"), false)
    assert.equal(source.includes('DATABASE_URL'), false)
  })

  test('production app does not import the demo server', () => {
    const source = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8')
    assert.equal(source.includes('stage4Demo'), false)
  })
})

describe('Stage 4 demo input', () => {
  test('rejects a part outside the demo fixture', () => {
    assert.throws(
      () =>
        parseDemoInput({
          periodStart: '2026-12-14',
          periodEnd: '2026-12-19',
          lines: [{ partNumber: 'NOT-A-PART', customerCollectQty: 10 }],
        }),
      /not a demo Robot G Assy part/
    )
  })

  test('rejects duplicate parts and non-positive quantities', () => {
    assert.throws(
      () =>
        parseDemoInput({
          periodStart: '2026-12-14',
          periodEnd: '2026-12-19',
          lines: [
            { partNumber: '5220AU50', customerCollectQty: 10 },
            { partNumber: '5220AU50', customerCollectQty: 20 },
          ],
        }),
      /Duplicate part/
    )
    assert.throws(
      () =>
        parseDemoInput({
          periodStart: '2026-12-14',
          periodEnd: '2026-12-19',
          lines: [{ partNumber: '5220AU50', customerCollectQty: 0 }],
        }),
      /positive integer/
    )
  })

  test('rejects a reversed period', () => {
    assert.throws(
      () =>
        parseDemoInput({
          periodStart: '2026-12-19',
          periodEnd: '2026-12-14',
          lines: [{ partNumber: '5220AU50', customerCollectQty: 10 }],
        }),
      /must not be after/
    )
  })
})

describe('Stage 4 demo calculation', () => {
  test('uses the shared Stage 4 core with the five dummy cycle times', () => {
    const input = parseDemoInput({
      periodStart: '2026-12-14',
      periodEnd: '2026-12-19',
      lines: DEMO_PARTS.map((p) => ({
        partNumber: p.partNumber,
        customerCollectQty: p.packaging * 6,
      })),
    })

    const draft = calculateDemoDraft(input)

    assert.equal(draft.dailyAllocations.length, 5)
    assert.equal(draft.weeklySummary.daysWithMasterDataMissing, 0)
    assert.equal(draft.weeklySummary.daysWithOverload, 0)

    for (const day of draft.dailyAllocations) {
      assert.equal(day.lines.length, 5)
      for (const line of day.lines) {
        assert.equal(line.cycleTimeSeconds, CYCLE_TIMES[line.partNumber])
        assert.equal(line.masterDataStatus, 'OK')
      }
    }

    for (const part of DEMO_PARTS) {
      const planned = part.packaging * 6
      const allocated = draft.dailyAllocations.reduce((sum, day) => {
        const rows = day.partShiftAllocations.filter((p) => p.partNumber === part.partNumber)
        return sum + rows.reduce((s, p) => s + p.totalPcs, 0)
      }, 0)
      // The demo's saved daily targets sum to six whole boxes.
      assert.equal(allocated, planned)
      assert.ok(allocated >= planned)
      assert.equal(allocated % part.packaging, 0)
    }
  })
})
