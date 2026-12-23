import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import {
  formatHotkeyEvent,
  getAudioFxBadge,
  getAudioFxRate,
  nextAudioFxMode,
  normalizeAudioFxMode,
} from '../src/core/audioFx.ts'

const saved = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k) => (saved.has(k) ? saved.get(k) : null),
    setItem: (k, v) => saved.set(k, String(v)),
    removeItem: (k) => saved.delete(k),
  },
})

const vite = await createServer({
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false },
})
after(() => vite.close())

const { useAudioFxStore } = await vite.ssrLoadModule('/src/store/audioFxStore.ts')
const { useListenTogetherStore } = await vite.ssrLoadModule('/src/store/listenTogetherStore.ts')
const {
  REVERB_DRY_GAIN,
  REVERB_WET_GAIN,
  generateReverbImpulseChannel,
} = await vite.ssrLoadModule('/src/core/audioReactive.ts')

test('audioFx mode helpers normalize, compute rate, and cycle cleanly', () => {
  assert.equal(normalizeAudioFxMode('slowed_reverb'), 'slowed_reverb')
  assert.equal(normalizeAudioFxMode('nightcore'), 'nightcore')
  assert.equal(normalizeAudioFxMode('unknown'), 'off')

  assert.equal(getAudioFxRate('off'), 1)
  assert.equal(getAudioFxRate('slowed_reverb'), 0.85)
  assert.equal(getAudioFxRate('nightcore'), 1.22)

  assert.equal(nextAudioFxMode('off'), 'slowed_reverb')
  assert.equal(nextAudioFxMode('slowed_reverb'), 'nightcore')
  assert.equal(nextAudioFxMode('nightcore'), 'off')
})

test('audioFxStore suspends, blocks changes during Listen Together, and restores afterward', () => {
  saved.clear()
  try {
    useListenTogetherStore.getState().setListenTogetherBridge(false, null, null, null)
    assert.equal(useAudioFxStore.getState().setMode('nightcore'), true)
    assert.equal(useAudioFxStore.getState().mode, 'nightcore')
    assert.equal(saved.get('netease_player_audio_fx'), 'nightcore')

    useListenTogetherStore.getState().setListenTogetherBridge(true, 'dual', null, null)
    assert.equal(useAudioFxStore.getState().suspendForListenTogether(), 'nightcore')
    assert.equal(useAudioFxStore.getState().mode, 'off')
    assert.equal(useAudioFxStore.getState().roomSuspendedMode, 'nightcore')
    // Must keep user's saved preference intact in case app closes inside a room.
    assert.equal(saved.get('netease_player_audio_fx'), 'nightcore')

    assert.equal(useAudioFxStore.getState().setMode('slowed_reverb'), false)
    assert.equal(useAudioFxStore.getState().cycleMode(), null)
    assert.equal(useAudioFxStore.getState().mode, 'off')

    useListenTogetherStore.getState().setListenTogetherBridge(false, null, null, null)
    assert.equal(useAudioFxStore.getState().restoreAfterListenTogether(), 'nightcore')
    assert.equal(useAudioFxStore.getState().mode, 'nightcore')
    assert.equal(useAudioFxStore.getState().roomSuspendedMode, null)

    // Reverb toggles independently across all modes (including inside Listen Together).
    useAudioFxStore.getState().setReverbEnabled(true)
    assert.equal(useAudioFxStore.getState().reverbEnabled, true)
    assert.equal(saved.get('netease_player_audio_fx_reverb'), 'true')
    assert.equal(getAudioFxBadge('nightcore', true), 'NC+R')
    assert.equal(getAudioFxBadge('slowed_reverb', false), 'Slowed')
    assert.equal(getAudioFxBadge('slowed_reverb', true), 'S+R')
    assert.equal(getAudioFxBadge('off', true), 'Rev')
    assert.equal(getAudioFxBadge('off', false), '')

    useListenTogetherStore.getState().setListenTogetherBridge(true, 'dual', null, null)
    useAudioFxStore.getState().suspendForListenTogether()
    assert.equal(useAudioFxStore.getState().mode, 'off')
    assert.equal(useAudioFxStore.getState().reverbEnabled, true)
    useAudioFxStore.getState().setReverbEnabled(false)
    assert.equal(useAudioFxStore.getState().reverbEnabled, false)
  } finally {
    useListenTogetherStore.getState().setListenTogetherBridge(false, null, null, null)
    useAudioFxStore.getState().setMode('off')
    useAudioFxStore.getState().setReverbEnabled(false)
  }
})

test('formatHotkeyEvent builds accelerator strings and rejects bare typing keys', () => {
  assert.equal(
    formatHotkeyEvent({
      key: ' ',
      code: 'Space',
      ctrlKey: true,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
    'Ctrl+Alt+Space',
  )
  assert.equal(
    formatHotkeyEvent({
      key: 'h',
      code: 'KeyH',
      ctrlKey: true,
      altKey: false,
      shiftKey: true,
      metaKey: false,
    }),
    'Ctrl+Shift+H',
  )
  assert.equal(
    formatHotkeyEvent({
      key: 'ArrowRight',
      code: 'ArrowRight',
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
    'Alt+Right',
  )
  assert.equal(
    formatHotkeyEvent({
      key: 'a',
      code: 'KeyA',
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
    null,
  )
  assert.equal(
    formatHotkeyEvent({
      key: 'Control',
      code: 'ControlLeft',
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
    null,
  )
  assert.equal(
    formatHotkeyEvent({
      key: 'MediaPlayPause',
      code: 'MediaPlayPause',
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
    'MediaPlayPause',
  )
})

test('web audio reverb impulse keeps audible normalized energy across sample rates', () => {
  const makeRng = () => {
    let seed = 0x12345678
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
  }
  const energyAt = (sr) => {
    const ir = generateReverbImpulseChannel(sr, makeRng())
    let sumSq = 0
    for (let i = 0; i < ir.length; i++) sumSq += ir[i] * ir[i]
    return sumSq
  }
  const e44 = energyAt(44100)
  const e48 = energyAt(48000)
  const e96 = energyAt(96000)
  assert.ok(Math.abs(e44 - 1) < 1e-4, `expected 44.1 kHz energy ~1, got ${e44}`)
  assert.ok(Math.abs(e48 - 44100 / 48000) < 1e-4, `expected 48 kHz energy ~0.919, got ${e48}`)
  assert.ok(Math.abs(e96 - 44100 / 96000) < 1e-4, `expected 96 kHz energy ~0.459, got ${e96}`)
  assert.ok(REVERB_WET_GAIN / REVERB_DRY_GAIN > 0.35)
})
