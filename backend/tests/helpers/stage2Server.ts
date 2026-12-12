import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import app from '../../src/app.js'

export async function startStage2Server() {
  const server: Server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const { port } = server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

export async function adjust(
  baseUrl: string,
  token: string,
  body: Record<string, unknown>,
) {
  const response = await fetch(`${baseUrl}/api/inventory/adjustment`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  let json: unknown = null
  try {
    json = await response.json()
  } catch {
    json = null
  }
  return { status: response.status, body: json as Record<string, unknown> | null }
}
