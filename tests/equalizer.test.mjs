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
  FILTER_TYPES, flatConfig, responseAt, automaticPreGain, parseConfig, parseResponse, exportConfig,
  autoEqualize, autoEqDefaults, eqResponse,
} = await server.ssrLoadModule('/src/core/equalizer.ts')

test('all five filter types have the selected response', () => {
  const band = { enabled: true, frequency: 1000, q: 0.71, gain: 6 }
  const at = (type, frequency) => responseAt({ ...band, type }, frequency)
  assert.ok(Math.abs(at('peaking', 1000) - 6) < 0.01)
  assert.ok(at('lowpass', 10000) < -35)
  assert.ok(at('highpass', 100) < -35)
  assert.ok(at('lowshelf', 100) > 5.9)
  assert.ok(at('highshelf', 10000) > 5.9)
  assert.equal(responseAt({ ...band, type: 'lowpass', enabled: false }, 10000), 0)
  assert.equal(automaticPreGain([{ ...band, type: 'peaking' }]), -6)
})

test('MOONDROP text and local JSON round trip', () => {
  const bands = FILTER_TYPES.map(({ value }, i) => ({ enabled: i !== 2, type: value, frequency: 1000 + i * 100, q: 0.71, gain: 2 }))
  const config = { ...flatConfig(), enabled: true, bands, preGain: -5 }
  assert.deepEqual(parseConfig(exportConfig(config)), config)
  assert.deepEqual(parseConfig(JSON.stringify(config)), config)
  assert.equal(parseConfig('[{"filter":3,"frequency":"100","gain":"2","q":"0.71"}]').bands[0].type, 'lowshelf')
})

test('automatic EQ fits target from imported frequency response', () => {
  const original = parseResponse('* REW Measurement\n20 60\n100 60\n500 60\n1000 66\n2000 60\n6000 60\n20000 60')
  const target = [[20, 60], [20000, 60]]
  const result = autoEqualize(original, target, 500, { ...autoEqDefaults, filterCount: 4 })
  assert.equal(result.length, 4)
  assert.ok(Math.abs(6 + eqResponse(result, 1000)) < 2)
})
