import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const toast = readFileSync(new URL('../src/components/ui/Toast.tsx', import.meta.url), 'utf8')
const styles = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8')

test('all toast tones share confirmation styling without changing toast behavior', () => {
  assert.match(toast, /className=\{`toast-item toast-item--\$\{toast\.tone\} glass glass--strong`\}/)
  assert.match(styles, /\.glass\s*\{[\s\S]*?border-radius:\s*var\(--radius-lg\)/)
  assert.match(styles, /\.glass--strong\s*\{[\s\S]*?box-shadow:\s*var\(--shadow-lift\)/)
  assert.match(styles, /\.toast-item\s*\{[\s\S]*?border-left:\s*3px solid;/)
  assert.match(styles, /--toast-color:\s*#1e7e34/)
  assert.match(styles, /--toast-color:\s*#c5221f/)
  assert.match(styles, /--toast-color:\s*#b45309/)
  assert.match(styles, /--toast-color:\s*#0369a1/)
  assert.match(styles, /overflow-wrap:\s*anywhere/)
  assert.match(styles, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.toast-item\s*\{\s*animation:\s*none;/)
  assert.match(styles, /\.toast-container\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?top:\s*12px;[\s\S]*?right:\s*12px;/)
  assert.match(toast, /toast\.duration \?\? 3000/)
  assert.match(toast, /role="region" aria-label="Notifications" aria-live="polite"/)
  assert.match(toast, /aria-label="Close notification \/ Tutup notifikasi"/)
})
