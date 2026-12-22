import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'

test('production CSS keeps unprefixed backdrop filters for popovers and dialogs', async () => {
  const { output } = await build({
    logLevel: 'error',
    build: { write: false },
  })
  const css = output
    .filter((asset) => asset.fileName.endsWith('.css'))
    .map((asset) => asset.source)
    .join('\n')
  const rules = [...css.matchAll(/([^{}]*data-overlay-blur[^{}]*)\{([^{}]*)\}/g)]

  for (const selector of [
    '.am-popover-enter',
    '.am-quality-menu',
    '.am-modal-card',
    '.am-modal-backdrop',
    'dialog::backdrop',
  ]) {
    const filters = rules
      .filter(([, selectors]) => selectors.includes(selector))
      .map(([, , declarations]) => declarations)
      .join(';')
    assert.match(filters, /(?:^|;)\s*backdrop-filter:\s*blur\(/, selector)
    assert.match(filters, /(?:^|;)\s*backdrop-filter:\s*none\b/, selector)
  }
})
