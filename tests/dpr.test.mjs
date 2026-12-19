import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { normalizeScaleMode, resolveEffectiveUiScale, UI_SCALE_PRESETS, readBrowserDisplayMetrics } =
  await server.ssrLoadModule('/src/core/dpr.ts')

test('自动模式保留系统缩放，不因高 DPI 或任务栏再次缩小', () => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5]) {
    globalThis.window = {
      devicePixelRatio: dpr,
      screen: { width: 1920 / dpr, height: 1080 / dpr, availHeight: 1080 / dpr - 40 },
    }
    try {
      assert.equal(readBrowserDisplayMetrics().scaleFactor, dpr)
      assert.equal(resolveEffectiveUiScale('auto'), 1)
    } finally {
      delete globalThis.window
    }
  }
})

test('手动缩放、旧配置和快捷键共用可读范围', () => {
  assert.deepEqual(UI_SCALE_PRESETS.map(({ value }) => value), ['auto', 0.9, 1, 1.1, 1.25, 1.5])
  for (const { value } of UI_SCALE_PRESETS) {
    assert.equal(normalizeScaleMode(value), value)
    assert.equal(resolveEffectiveUiScale(value), value === 'auto' ? 1 : value)
  }
  assert.equal(normalizeScaleMode(0.7), 0.9)
  assert.equal(normalizeScaleMode(1.75), 1.5)
  for (const invalid of [undefined, null, NaN, Infinity, '150%']) {
    assert.equal(normalizeScaleMode(invalid), 'auto')
  }
})
