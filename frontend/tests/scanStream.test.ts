import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const scanStreamSource = readFileSync(new URL('../src/lib/scanStream.ts', import.meta.url), 'utf8')

const TOKEN_KEY = 'wpc.api-token.v1'

// Node has no browser localStorage; api.ts reads/writes it lazily.
const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value)
  },
  removeItem: (key: string) => {
    store.delete(key)
  },
  clear: () => store.clear(),
  key: () => null,
  length: 0,
}

const { parseSseChunk, openScanStream } = await import('../src/lib/scanStream.js')

async function flush(times = 20): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve()
  await new Promise((resolve) => setImmediate(resolve))
}

function sseBody(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

function streamResponse(chunks: string[], status = 200): unknown {
  return { status, ok: status >= 200 && status < 300, body: sseBody(chunks) }
}

test('parses complete SSE frames and keeps partial remainder', () => {
  const result = parseSseChunk('event: snapshot\ndata: {"pending":{"assy":1}}\n\nevent: sc')
  assert.equal(result.frames.length, 1)
  assert.equal(result.frames[0].name, 'snapshot')
  assert.equal(result.remainder, 'event: sc')
})

test('stream sends bearer token and handles 401 without device credential', () => {
  // source-string assertions:
  // includes "Authorization: Bearer ${token}"
  // includes "clearToken()"
  // does not include "pairingCode"
  assert.ok(scanStreamSource.includes('Authorization: Bearer ${token}') || scanStreamSource.includes('Bearer ${token}'))
  assert.ok(scanStreamSource.includes('clearToken()'))
  assert.ok(!scanStreamSource.includes('pairingCode'))
})

test('parses multi-line data, CRLF, comments, and default event name', () => {
  const result = parseSseChunk(': heartbeat\r\n\r\ndata: {"a":1,\r\ndata: "b":2}\r\n\r\ndata: plain\n\n')
  assert.equal(result.frames.length, 2)
  assert.equal(result.frames[0].name, 'message')
  assert.deepEqual(result.frames[0].data, { a: 1, b: 2 })
  assert.equal(result.frames[1].data, 'plain')
  assert.equal(result.remainder, '')
})

test('dispatches no frame for comment-only heartbeat blocks', () => {
  const result = parseSseChunk(': heartbeat\n\n')
  assert.equal(result.frames.length, 0)
  assert.equal(result.remainder, '')
})

test('fetch uses BASE_URL, bearer token, and event-stream accept', async () => {
  store.set(TOKEN_KEY, 'test-token')
  const calls: Array<{ url: string; init: RequestInit | undefined }> = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return Promise.resolve(streamResponse(['event: snapshot\ndata: {"pending":{"assy":1}}\n\n']))
  }) as typeof fetch
  try {
    const frames: unknown[] = []
    const dispose = openScanStream({ onFrame: (f) => frames.push(f), onUnauthorized: () => {}, onError: () => {} })
    await flush()
    dispose()
    assert.equal(calls.length >= 1, true)
    assert.ok(calls[0].url.endsWith('/scan/events'))
    const headers = new Headers(calls[0].init?.headers)
    assert.equal(headers.get('Authorization'), 'Bearer test-token')
    assert.equal(headers.get('Accept'), 'text/event-stream')
    assert.equal(JSON.stringify(frames[0]), JSON.stringify({ name: 'snapshot', data: { pending: { assy: 1 } } }))
  } finally {
    globalThis.fetch = originalFetch
    store.clear()
  }
})

test('dispatches frames across split chunks in order', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (() =>
    Promise.resolve(
      streamResponse([
        'event: snapshot\ndata: {"pend',
        'ing":{"assy":1}}\n\nevent: scan\ndata: {"partNumber":"PN-1"',
        '}\n\n',
      ]),
    )) as typeof fetch
  try {
    const frames: Array<{ name: string; data: unknown }> = []
    const dispose = openScanStream({ onFrame: (f) => frames.push(f), onUnauthorized: () => {}, onError: () => {} })
    await flush()
    dispose()
    assert.deepEqual(frames.map((f) => f.name), ['snapshot', 'scan'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('401 clears token, calls onUnauthorized once, no onError, no reconnect', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  store.set(TOKEN_KEY, 'test-token')
  let fetchCalls = 0
  let unauthorized = 0
  let errors = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = (() => {
    fetchCalls++
    return Promise.resolve(streamResponse([], 401))
  }) as typeof fetch
  try {
    const dispose = openScanStream({
      onFrame: () => {},
      onUnauthorized: () => unauthorized++,
      onError: () => errors++,
    })
    await flush()
    assert.equal(fetchCalls, 1)
    assert.equal(unauthorized, 1)
    assert.equal(errors, 0)
    assert.equal(store.has(TOKEN_KEY), false) // clearToken() ran
    t.mock.timers.tick(10_000)
    await flush()
    assert.equal(fetchCalls, 1) // no reconnect
    dispose()
  } finally {
    globalThis.fetch = originalFetch
    store.clear()
  }
})

test('network error calls onError and reconnects after 1500ms', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let fetchCalls = 0
  const errors: unknown[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = (() => {
    fetchCalls++
    return Promise.reject(new Error('boom'))
  }) as typeof fetch
  try {
    const dispose = openScanStream({ onFrame: () => {}, onUnauthorized: () => {}, onError: (e) => errors.push(e) })
    await flush()
    assert.equal(fetchCalls, 1)
    assert.equal(errors.length, 1)
    t.mock.timers.tick(1500)
    await flush()
    assert.equal(fetchCalls, 2)
    assert.equal(errors.length, 2)
    dispose()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('normal stream end without 401 calls onError and reconnects after 1500ms', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let fetchCalls = 0
  const errors: unknown[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = (() => {
    fetchCalls++
    return Promise.resolve(streamResponse(['event: scan\ndata: {}\n\n']))
  }) as typeof fetch
  try {
    const dispose = openScanStream({ onFrame: () => {}, onUnauthorized: () => {}, onError: (e) => errors.push(e) })
    await flush()
    assert.equal(fetchCalls, 1)
    assert.equal(errors.length, 1)
    t.mock.timers.tick(1500)
    await flush()
    assert.equal(fetchCalls, 2)
    dispose()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('disposer aborts fetch and clears pending reconnect timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let fetchCalls = 0
  let capturedSignal: AbortSignal | null | undefined
  const originalFetch = globalThis.fetch
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    fetchCalls++
    capturedSignal = init?.signal
    return Promise.resolve(streamResponse([])) // ends immediately -> schedules reconnect
  }) as typeof fetch
  try {
    const dispose = openScanStream({ onFrame: () => {}, onUnauthorized: () => {}, onError: () => {} })
    await flush()
    assert.equal(fetchCalls, 1)
    dispose() // must clear the pending 1500ms reconnect timer
    t.mock.timers.tick(10_000)
    await flush()
    assert.equal(fetchCalls, 1)
    assert.equal(capturedSignal?.aborted, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('disposer aborts in-flight fetch', async () => {
  let capturedSignal: AbortSignal | null | undefined
  const originalFetch = globalThis.fetch
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    capturedSignal = init?.signal
    return new Promise(() => {}) // never resolves
  }) as typeof fetch
  try {
    const dispose = openScanStream({ onFrame: () => {}, onUnauthorized: () => {}, onError: () => {} })
    await flush()
    dispose()
    assert.equal(capturedSignal?.aborted, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})
