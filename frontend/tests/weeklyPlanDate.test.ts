import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatDateIndo } from '../src/lib/utils'

describe('formatDateIndo', () => {
  it('formats date-only strings', () => {
    assert.doesNotThrow(() => formatDateIndo('2026-12-14'))
  })

  it('formats the ISO datetime strings the weekly plan API returns', () => {
    assert.equal(
      formatDateIndo('2026-12-14T00:00:00.000Z'),
      formatDateIndo('2026-12-14'),
    )
  })
})
