export type AudioFxMode = 'off' | 'slowed_reverb' | 'nightcore'

export interface AudioFxOption {
  id: AudioFxMode
  label: string
  shortLabel: string
  desc: string
  rate: number
}

export const AUDIO_FX_OPTIONS: readonly AudioFxOption[] = [
  {
    id: 'off',
    label: '原声',
    shortLabel: '',
    desc: '1.0× 原速原调',
    rate: 1,
  },
  {
    id: 'slowed_reverb',
    label: 'Slowed',
    shortLabel: 'Slowed',
    desc: '0.85× 慢放降调',
    rate: 0.85,
  },
  {
    id: 'nightcore',
    label: 'Nightcore',
    shortLabel: 'NC',
    desc: '1.22× 提速升调',
    rate: 1.22,
  },
]

export function getAudioFxBadge(mode: AudioFxMode, reverbEnabled: boolean): string {
  if (mode === 'slowed_reverb') return reverbEnabled ? 'S+R' : 'Slowed'
  if (mode === 'nightcore') return reverbEnabled ? 'NC+R' : 'NC'
  return reverbEnabled ? 'Rev' : ''
}

export function normalizeAudioFxMode(raw: unknown): AudioFxMode {
  return raw === 'slowed_reverb' || raw === 'nightcore' ? raw : 'off'
}

export function getAudioFxRate(mode: AudioFxMode): number {
  return mode === 'slowed_reverb' ? 0.85 : mode === 'nightcore' ? 1.22 : 1
}

export function getAudioFxOption(mode: AudioFxMode): AudioFxOption {
  return AUDIO_FX_OPTIONS.find((item) => item.id === mode) ?? AUDIO_FX_OPTIONS[0]
}

export function nextAudioFxMode(current: AudioFxMode): AudioFxMode {
  if (current === 'off') return 'slowed_reverb'
  if (current === 'slowed_reverb') return 'nightcore'
  return 'off'
}

export function formatHotkeyEvent(e: KeyboardEvent): string | null {
  const modifierOnly = ['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(e.key)
  if (modifierOnly) return null

  const parts: string[] = []
  if (e.ctrlKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (e.metaKey) parts.push('Win')

  const key = normalizeKeyName(e)
  if (!key) return null
  const isMediaKey =
    key === 'MediaPlayPause' ||
    key === 'MediaTrackNext' ||
    key === 'MediaTrackPrevious' ||
    key === 'AudioVolumeUp' ||
    key === 'AudioVolumeDown' ||
    key === 'AudioVolumeMute'
  if (!isMediaKey && parts.length === 0) return null

  parts.push(key)
  return parts.join('+')
}

function normalizeKeyName(e: KeyboardEvent): string | null {
  const code = e.code
  if (code === 'Space') return 'Space'
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase()
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5)
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code
  const map: Record<string, string> = {
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    Enter: 'Enter',
    Tab: 'Tab',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Minus: 'Minus',
    Equal: 'Plus',
    Comma: 'Comma',
    Period: 'Period',
    Slash: 'Slash',
    Semicolon: 'Semicolon',
    Quote: 'Quote',
    BracketLeft: 'BracketLeft',
    BracketRight: 'BracketRight',
    Backslash: 'Backslash',
    Backquote: 'Backquote',
    MediaPlayPause: 'MediaPlayPause',
    MediaTrackNext: 'MediaTrackNext',
    MediaTrackPrevious: 'MediaTrackPrevious',
    AudioVolumeUp: 'AudioVolumeUp',
    AudioVolumeDown: 'AudioVolumeDown',
    AudioVolumeMute: 'AudioVolumeMute',
  }
  return map[code] ?? null
}
