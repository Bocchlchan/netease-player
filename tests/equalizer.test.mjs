import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const {
  EQ_BANDS,
  EQ_PRESETS,
  clampBandDb,
  computePreampGain,
  detectPresetId,
  formatDb,
  normalizeGains,
} = await server.ssrLoadModule('/src/core/equalizer.ts')

test('EQ presets all match band count and round-trip through detectPresetId', () => {
  assert.equal(EQ_BANDS.length, 10)
  for (const preset of EQ_PRESETS) {
    assert.equal(preset.gains.length, EQ_BANDS.length)
    assert.equal(detectPresetId(preset.gains), preset.id)
  }
  assert.equal(detectPresetId([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'custom')
})

test('clampBandDb, normalizeGains, computePreampGain, and formatDb handle edge cases', () => {
  assert.equal(clampBandDb(19), 12)
  assert.equal(clampBandDb(-18), -12)
  assert.equal(clampBandDb(2.3), 2.5)
  assert.equal(clampBandDb(Number.NaN), 0)
  assert.deepEqual(normalizeGains([1, 2]), Array(10).fill(0))
  assert.equal(computePreampGain(false, [6, 6, 0, 0, 0, 0, 0, 0, 0, 0]), 1)
  assert.equal(computePreampGain(true, [-6, -2, 0, 0, 0, 0, 0, 0, 0, 0]), 1)
  assert.ok(computePreampGain(true, [6, 0, 0, 0, 0, 0, 0, 0, 0, 0]) < 1)
  assert.equal(formatDb(0), '0')
  assert.equal(formatDb(3), '+3')
  assert.equal(formatDb(-2.5), '-2.5')
})
