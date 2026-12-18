import { startTestServer } from './testServer.js'

export async function startStage2Server() {
  return startTestServer()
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
