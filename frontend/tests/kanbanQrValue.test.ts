import assert from 'node:assert/strict'
import { test } from 'node:test'
import QRCode from 'qrcode'
import jsQR from 'jsqr'

const { kanbanQrValue } = await import('../src/lib/kanbanQr.js')

function decodeQr(value: string): string | null {
  const qr = QRCode.create(value, { errorCorrectionLevel: 'M' })
  const size = qr.modules.size
  const scale = 4
  const margin = 4
  const dimension = (size + margin * 2) * scale
  const pixels = new Uint8ClampedArray(dimension * dimension * 4).fill(255)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!qr.modules.get(x, y)) continue
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          const offset = (((y + margin) * scale + sy) * dimension + ((x + margin) * scale + sx)) * 4
          pixels[offset] = 0
          pixels[offset + 1] = 0
          pixels[offset + 2] = 0
          pixels[offset + 3] = 255
        }
      }
    }
  }
  return jsQR(pixels, dimension, dimension)?.data ?? null
}

test('QR value normalizes to the part number only', () => {
  assert.equal(kanbanQrValue({ partNumber: ' 5220ba42 ' }), '5220BA42')
  assert.equal(kanbanQrValue({ partNumber: '75114W000P' }), '75114W000P')
})

test('QR round-trip decodes to exactly the part number, never JSON', () => {
  for (const partNumber of ['5220BA42', '75114W000P', 'MF927320']) {
    const value = kanbanQrValue({ partNumber })
    const decoded = decodeQr(value)
    assert.equal(decoded, partNumber)
    assert.ok(decoded && !decoded.startsWith('{'))
    assert.match(decoded!, /^[A-Z0-9]+$/)
  }
})
