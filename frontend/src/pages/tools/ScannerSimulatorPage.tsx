import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createScanDedupe } from '../../lib/scanDedupe'
import { buildSimulatorPayload, postSimulatorScan } from '../../lib/scannerSimulatorApi'
import { detectQrFromStream, isBarcodeDetectorSupported } from '../../lib/barcodeDetector'

interface ScanResult {
  destination: string
  request: { code: string }
}

// Hidden testing tool: simulates a wireless scanner. Pairing stays in memory only.
export function ScannerSimulatorPage() {
  const [pairingCode, setPairingCode] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const [result, setResult] = useState<ScanResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const dedupe = useMemo(() => createScanDedupe(3000), [])
  const cameraSupported =
    isBarcodeDetectorSupported() && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const scanCode = code
    if (dedupe.shouldIgnore(scanCode)) return
    setBusy(true)
    setError(null)
    try {
      const response = await postSimulatorScan(buildSimulatorPayload(pairingCode, scanCode))
      setResult(response as ScanResult)
    } catch (err) {
      setResult(null)
      setError(err instanceof Error ? err.message : 'Scan failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCamera() {
    const video = videoRef.current
    if (!video || !cameraSupported || !navigator.mediaDevices?.getUserMedia) return
    let stream: MediaStream | null = null
    setCameraActive(true)
    setError(null)
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      video.srcObject = stream
      await video.play().catch(() => undefined)
      for (let attempt = 0; attempt < 10; attempt++) {
        const value = await detectQrFromStream(video)
        if (value) {
          setCode(value)
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera unavailable.')
    } finally {
      stream?.getTracks().forEach((track) => track.stop())
      video.srcObject = null
      setCameraActive(false)
    }
  }

  return (
    <div className="state-page">
      <main className="state-card card scanner-simulator">
        <h1>Scanner Simulator</h1>
        <p>
          Simulates a wireless scanner for LAN testing. Pairing code is sent as-is; no login token is used and pairing
          is never stored.
        </p>
        <form onSubmit={handleSubmit}>
          <div>
            <label htmlFor="simulator-pairing">Pairing code</label>
            <input
              id="simulator-pairing"
              value={pairingCode}
              onChange={(event) => setPairingCode(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div>
            <label htmlFor="simulator-code">Scan code</label>
            <input
              id="simulator-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          {cameraSupported && (
            <button type="button" onClick={handleCamera} disabled={busy || cameraActive}>
              Scan QR with camera
            </button>
          )}
          <button type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Submit scan'}
          </button>
        </form>
        <video ref={videoRef} playsInline muted hidden={!cameraActive} style={{ maxWidth: '100%' }} />
        {error && <p role="alert">{error}</p>}
        {result && (
          <section aria-label="Scan result">
            <h2>Scan result</h2>
            <dl>
              <dt>Destination</dt>
              <dd>{result.destination}</dd>
              <dt>Code</dt>
              <dd>{result.request.code}</dd>
            </dl>
          </section>
        )}
      </main>
    </div>
  )
}
