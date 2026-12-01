import assert from 'node:assert/strict'
import { test } from 'node:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
})

const { scanKanban } = await import('../src/lib/inventoryApi.js')

test('scanKanban sends HID source with the session token', async () => {
  store.set('wpc.api-token.v1', 'token-123')
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return new Response(JSON.stringify({ destination: 'part', request: { code: 'SCAN-1' } }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const code = '{"version":1,"kanbanId":"KANBAN-12345"}'
    await scanKanban({ code, source: 'hid' })

    assert.equal(calls.length, 1)
    assert.match(calls[0].url, /\/scan$/)
    assert.equal(calls[0].init?.method, 'POST')
    const body = JSON.parse(String(calls[0].init?.body)) as Record<string, unknown>
    assert.equal(body.source, 'hid')
    assert.equal(body.code, code)
    assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), 'Bearer token-123')
  } finally {
    globalThis.fetch = originalFetch
    store.clear()
  }
})
