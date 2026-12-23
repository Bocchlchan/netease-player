import { create } from 'zustand'
import {
  getAudioFxOption,
  getAudioFxRate,
  nextAudioFxMode,
  normalizeAudioFxMode,
  type AudioFxMode,
} from '../core/audioFx'
import { setWebAudioFxMode } from '../core/audioReactive'
import { useListenTogetherStore } from './listenTogetherStore'

const STORAGE_KEY = 'netease_player_audio_fx'
const REVERB_KEY = 'netease_player_audio_fx_reverb'

function loadMode(): AudioFxMode {
  try {
    return normalizeAudioFxMode(localStorage.getItem(STORAGE_KEY))
  } catch {
    return 'off'
  }
}

function loadReverb(initialMode: AudioFxMode): boolean {
  try {
    const raw = localStorage.getItem(REVERB_KEY)
    if (raw === 'true') return true
    if (raw === 'false') return false
    return initialMode === 'slowed_reverb'
  } catch {
    return initialMode === 'slowed_reverb'
  }
}

function applyLiveState(mode: AudioFxMode, reverbEnabled: boolean) {
  setWebAudioFxMode(mode, reverbEnabled)
  if (typeof window !== 'undefined') {
    void window.electronAPI?.hifiSetFx?.(mode, reverbEnabled)
  }
}

function persistAndApplyMode(mode: AudioFxMode, reverbEnabled: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, mode)
    localStorage.setItem(REVERB_KEY, String(reverbEnabled))
  } catch {
    // Session-only fallback
  }
  applyLiveState(mode, reverbEnabled)
}

interface AudioFxStore {
  mode: AudioFxMode
  reverbEnabled: boolean
  roomSuspendedMode: AudioFxMode | null
  setMode: (mode: AudioFxMode) => boolean
  setReverbEnabled: (enabled: boolean) => void
  cycleMode: () => AudioFxMode | null
  suspendForListenTogether: () => AudioFxMode | null
  restoreAfterListenTogether: () => AudioFxMode | null
}

const initialMode = loadMode()
const initialReverb = loadReverb(initialMode)
setWebAudioFxMode(initialMode, initialReverb)

export const useAudioFxStore = create<AudioFxStore>((set, get) => ({
  mode: initialMode,
  reverbEnabled: initialReverb,
  roomSuspendedMode: null,

  setMode: (mode) => {
    const next = normalizeAudioFxMode(mode)
    if (next !== 'off' && useListenTogetherStore.getState().inRoom) {
      return false
    }
    const reverb = get().reverbEnabled
    if (get().mode === next && get().roomSuspendedMode === null) return true
    persistAndApplyMode(next, reverb)
    set({ mode: next, roomSuspendedMode: null })
    return true
  },

  setReverbEnabled: (enabled) => {
    const nextReverb = Boolean(enabled)
    if (get().reverbEnabled === nextReverb) return
    const curMode = get().mode
    persistAndApplyMode(curMode, nextReverb)
    set({ reverbEnabled: nextReverb })
  },

  cycleMode: () => {
    if (useListenTogetherStore.getState().inRoom) {
      return null
    }
    const next = nextAudioFxMode(get().mode)
    persistAndApplyMode(next, get().reverbEnabled)
    set({ mode: next, roomSuspendedMode: null })
    return next
  },

  suspendForListenTogether: () => {
    const current = get().mode
    if (current === 'off') return null
    // Do not overwrite localStorage so closing the app in a room preserves user's preference.
    // Reverb does not alter playback speed so it stays intact during Listen Together.
    applyLiveState('off', get().reverbEnabled)
    set({ mode: 'off', roomSuspendedMode: current })
    return current
  },

  restoreAfterListenTogether: () => {
    const saved = get().roomSuspendedMode
    if (!saved) return null
    persistAndApplyMode(saved, get().reverbEnabled)
    set({ mode: saved, roomSuspendedMode: null })
    return saved
  },
}))

export function selectAudioFxRate(state: AudioFxStore): number {
  return getAudioFxRate(state.mode)
}

export function selectAudioFxLabel(state: AudioFxStore): string {
  return getAudioFxOption(state.mode).label
}
