import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  calculateShiftBalance,
  calculateSpares,
} from '../../src/modules/weekly-plan/productionPlanning.service.js'

describe('Production Planning Engine — Shift Balancing', () => {
  describe('calculateShiftBalance() — Normal phase M <= 900', () => {
    test('M = 200: targetS1=130, targetS2=70, normal only', () => {
      // targetS1 = (200+60)/2 = 130, targetS2 = (200-60)/2 = 70
      const result = calculateShiftBalance(200)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 130) // S1 normal = targetS1
      assert.equal(result.overtimeMinutes, 0)
      assert.equal(result.totalMinutes, 200)
      assert.equal(result.isOverload, false)
      assert.equal(result.isOvertime, false)
    })

    test('M = 40: targetS1=40, targetS2=0, S1 only (M < 60)', () => {
      const result = calculateShiftBalance(40)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 40) // All to S1 when M < 60
      assert.equal(result.overtimeMinutes, 0)
      assert.equal(result.totalMinutes, 40)
      assert.equal(result.isOverload, false)
      assert.equal(result.isOvertime, false)
    })

    test('M = 60: boundary M<60, S1 gets all', () => {
      const result = calculateShiftBalance(60)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 60)
      assert.equal(result.overtimeMinutes, 0)
    })

    test('M = 780: targets S1=420, S2=360, balanced normal', () => {
      // targetS1 = (780+60)/2 = 420, targetS2 = (780-60)/2 = 360
      const result = calculateShiftBalance(780)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 420)
      assert.equal(result.overtimeMinutes, 0)
      assert.equal(result.totalMinutes, 780)
      assert.equal(result.isOverload, false)
      assert.equal(result.isOvertime, false)
    })

    test('M = 900: exact boundary S1=480, S2=420, no overtime', () => {
      // targetS1 = (900+60)/2 = 480, targetS2 = (900-60)/2 = 420
      const result = calculateShiftBalance(900)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 480)
      assert.equal(result.overtimeMinutes, 0)
      assert.equal(result.totalMinutes, 900)
      assert.equal(result.isOverload, false)
      assert.equal(result.isOvertime, false)
    })

    test('M = 600: balanced targets S1=330, S2=270', () => {
      // targetS1 = (600+60)/2 = 330, targetS2 = (600-60)/2 = 270
      const result = calculateShiftBalance(600)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 330)
      assert.equal(result.overtimeMinutes, 0)
      assert.equal(result.totalMinutes, 600)
    })
  })

  describe('calculateShiftBalance() — Overtime phase 900 < M <= 1250', () => {
    test('M = 950: R=50, OT1=50, OT2=0, S1=530, S2=420', () => {
      // R = 950 - 900 = 50, R <= 50 → OT1=R=50, OT2=0
      // S1 normal=480, OT1=50, S2 normal=420, OT2=0
      const result = calculateShiftBalance(950)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 480) // S1 normal
      assert.equal(result.overtimeMinutes, 50) // OT1
      assert.equal(result.totalMinutes, 950)
      assert.equal(result.isOverload, false)
      assert.equal(result.isOvertime, true)
    })

    test('M = 1000: R=100 > 50, OT1=75, OT2=25', () => {
      // R = 1000 - 900 = 100, R > 50
      // OT1 = (100 + 50) / 2 = 75, OT2 = (100 - 50) / 2 = 25
      // S1 = 480 + 75 = 555, S2 = 420 + 25 = 445
      const result = calculateShiftBalance(1000)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 480)
      assert.equal(result.overtimeMinutes, 75)
      assert.equal(result.totalMinutes, 1000)
      assert.equal(result.isOverload, false)
      assert.equal(result.isOvertime, true)
    })

    test('M = 1060: R=160, OT1=105, OT2=55', () => {
      // R = 1060 - 900 = 160
      // OT1 = (160 + 50) / 2 = 105, OT2 = (160 - 50) / 2 = 55
      const result = calculateShiftBalance(1060)
      assert.equal(result.targetShift, 1)
      assert.equal(result.normalMinutes, 480)
      assert.equal(result.overtimeMinutes, 105)
      assert.equal(result.totalMinutes, 1060)
      assert.equal(result.isOvertime, true)
    })

    test('M = 1150: R=250, OT1=150, OT2=100', () => {
      // R = 250
      // OT1 = (250 + 50) / 2 = 150 → capped at 200
      // OT2 = (250 - 50) / 2 = 100 → capped at 150
      const result = calculateShiftBalance(1150)
      assert.equal(result.isOvertime, true)
    })

    test('M = 1200: near max overtime', () => {
      const result = calculateShiftBalance(1200)
      assert.equal(result.totalMinutes, 1200)
      assert.equal(result.isOvertime, true)
    })
  })

  describe('calculateShiftBalance() — Overload phase M > 1250', () => {
    test('M = 1250: exact max both shifts', () => {
      // M = 1250 = max capacity, both shifts at max with overtime
      // S1 = 680, S2 = 570, overload = 0
      const result = calculateShiftBalance(1250)
      assert.equal(result.targetShift, 2)
      assert.equal(result.totalMinutes, 1250)
      assert.equal(result.isOverload, false) // exactly at max, not overload
      assert.equal(result.isOvertime, true)
    })

    test('M = 1300: overload = 50', () => {
      // overload = 1300 - 1250 = 50
      const result = calculateShiftBalance(1300)
      assert.equal(result.targetShift, 2)
      assert.equal(result.totalMinutes, 1250) // max capacity, not including overload
      assert.equal(result.isOverload, true)
      assert.equal(result.isOvertime, true)
    })

    test('M = 2000: large overload', () => {
      const result = calculateShiftBalance(2000)
      assert.equal(result.targetShift, 2)
      assert.equal(result.totalMinutes, 1250)
      assert.equal(result.isOverload, true)
      assert.equal(result.isOvertime, true)
    })
  })

  describe('calculateSpares()', () => {
    test('empty allocation has full spare capacity S1', () => {
      const spares = calculateSpares(1, 0, 0)
      assert.equal(spares.normalSpareMinutes, 480)
      assert.equal(spares.overtimeSpareMinutes, 200)
      assert.equal(spares.totalSpareMinutes, 680)
    })

    test('half capacity used S1', () => {
      const spares = calculateSpares(1, 240, 0)
      assert.equal(spares.normalSpareMinutes, 240)
      assert.equal(spares.overtimeSpareMinutes, 200)
      assert.equal(spares.totalSpareMinutes, 440)
    })

    test('full S1 capacity used', () => {
      const spares = calculateSpares(1, 480, 200)
      assert.equal(spares.normalSpareMinutes, 0)
      assert.equal(spares.overtimeSpareMinutes, 0)
      assert.equal(spares.totalSpareMinutes, 0)
    })

    test('S2 spare calculation', () => {
      const spares = calculateSpares(2, 0, 0)
      assert.equal(spares.normalSpareMinutes, 420)
      assert.equal(spares.overtimeSpareMinutes, 150)
      assert.equal(spares.totalSpareMinutes, 570)
    })

    test('S1 normal full, some overtime used', () => {
      const spares = calculateSpares(1, 480, 100)
      assert.equal(spares.normalSpareMinutes, 0)
      assert.equal(spares.overtimeSpareMinutes, 100)
      assert.equal(spares.totalSpareMinutes, 100)
    })
  })
})