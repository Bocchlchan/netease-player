import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatHotkeyEvent,
  getAudioFxRate,
  nextAudioFxMode,
  normalizeAudioFxMode,
} from '../src/core/audioFx.ts'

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
