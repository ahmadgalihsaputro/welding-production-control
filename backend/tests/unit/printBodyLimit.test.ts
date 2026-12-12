import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('app configures an explicit JSON body limit for PNG spool requests', () => {
  const source = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8')
  assert.match(source, /express\.json\(\{\s*limit:\s*['"]\d+mb['"]\s*\}\)/)
})
