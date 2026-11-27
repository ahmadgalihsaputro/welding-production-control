export interface SimulatorScanPayload {
  pairingCode: string
  code: string
  source: 'wireless'
}

// Pairing stays exactly as typed; backend normalizes it.
export function buildSimulatorPayload(pairingCode: string, code: string): SimulatorScanPayload {
  return { pairingCode, code, source: 'wireless' }
}

// Pairing-only scan: plain fetch, no login token.
export async function postSimulatorScan(
  payload: SimulatorScanPayload,
  apiUrl: string = import.meta.env.VITE_API_URL ?? '/api',
): Promise<unknown> {
  const response = await fetch(`${apiUrl}/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : `Permintaan gagal (HTTP ${response.status}).`
    throw new Error(message)
  }
  return body
}
