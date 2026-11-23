import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('both kanban previews render the shared label component', () => {
  for (const path of [
    '../src/pages/settings/PrintingPage.tsx',
    '../src/pages/master/KanbanConfigPage.tsx',
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.ok(source.includes('<KanbanLabelPreview'), `${path} must use the shared component`)
    assert.ok(!source.includes('<QRCodeSVG'), `${path} must not keep inline label QR`)
  }
})

test('shared label renders the company logo at the top right', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("import askaLogo from '../../assets/aska_icon.png'"))
  assert.ok(source.includes('kanban-label-preview__logo'))
})

test('shared label renders a Status detail cell', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("label: 'Status'"), 'shared label must render a Status detail cell')
})

test('Kanban form preview uses the shared label instead of inline markup', () => {
  const source = readFileSync(
    new URL('../src/pages/master/KanbanConfigPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes('kanban-config-preview__label'), 'inline label markup must be removed')
  assert.ok(!source.includes('WPC · KANBAN'), 'inline header must be removed')
  assert.ok(
    (source.match(/<KanbanLabelPreview/g) ?? []).length >= 2,
    'form preview and saved preview must both use the shared component',
  )
})
