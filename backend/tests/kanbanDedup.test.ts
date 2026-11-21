import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasCompletedSource } from '../src/lib/queue.js'

test('no completed source rows is not a duplicate', () => {
  assert.equal(hasCompletedSource([]), false)
})

test('null completed source is not a duplicate', () => {
  assert.equal(hasCompletedSource([{ sourceBarcodePayload: null }]), false)
})

test('matching completed source is a duplicate', () => {
  assert.equal(hasCompletedSource([{ sourceBarcodePayload: 'KAN-1' }]), true)
})
