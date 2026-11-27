import { BASE_URL, clearToken, getToken } from './api.js'

export interface ScanStreamFrame {
  name: string
  data: unknown
}

const RECONNECT_DELAY_MS = 1500
const EVENT_BLOCK_BOUNDARY = /\r\n\r\n|\n\n|\r\r/

function parseData(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function parseBlock(block: string): ScanStreamFrame | null {
  let name = 'message'
  const dataLines: string[] = []
  for (const line of block.split(/\r\n|\n|\r/)) {
    if (line === '' || line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') name = value
    else if (field === 'data') dataLines.push(value)
  }
  if (dataLines.length === 0) return null
  return { name, data: parseData(dataLines.join('\n')) }
}

export function parseSseChunk(chunk: string): { frames: ScanStreamFrame[]; remainder: string } {
  const frames: ScanStreamFrame[] = []
  let buffer = chunk
  let boundary = EVENT_BLOCK_BOUNDARY.exec(buffer)
  while (boundary) {
    const block = buffer.slice(0, boundary.index)
    buffer = buffer.slice(boundary.index + boundary[0].length)
    const frame = parseBlock(block)
    if (frame) frames.push(frame)
    boundary = EVENT_BLOCK_BOUNDARY.exec(buffer)
  }
  return { frames, remainder: buffer }
}

export function openScanStream(options: {
  onFrame(frame: ScanStreamFrame): void
  onUnauthorized(): void
  onError(error: unknown): void
}): () => void {
  let disposed = false
  let unauthorized = false
  let controller: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const scheduleReconnect = () => {
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void connect()
    }, RECONNECT_DELAY_MS)
  }

  const connect = async (): Promise<void> => {
    if (disposed || unauthorized) return
    const localController = new AbortController()
    controller = localController
    let remainder = ''
    try {
      const token = getToken()
      const response = await fetch(`${BASE_URL}/scan/events`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: localController.signal,
      })
      if (disposed || unauthorized) return
      if (response.status === 401) {
        unauthorized = true
        clearToken()
        options.onUnauthorized()
        return
      }
      if (!response.ok || !response.body) {
        throw new Error(`Scan stream failed (HTTP ${response.status}).`)
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (disposed || unauthorized) return
          if (done) break
          const parsed = parseSseChunk(remainder + decoder.decode(value, { stream: true }))
          remainder = parsed.remainder
          for (const frame of parsed.frames) options.onFrame(frame)
        }
      } finally {
        reader.releaseLock()
      }
      if (disposed || unauthorized) return
      options.onError(new Error('Scan stream ended.'))
      scheduleReconnect()
    } catch (error) {
      if (disposed || unauthorized) return
      options.onError(error)
      scheduleReconnect()
    }
  }

  void connect()

  return () => {
    disposed = true
    clearTimer()
    controller?.abort()
    controller = null
  }
}
