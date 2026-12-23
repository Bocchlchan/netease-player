import { create } from 'zustand'
import {
  getAudioFxOption,
  getAudioFxRate,
  nextAudioFxMode,
  normalizeAudioFxMode,
  type AudioFxMode,
} from '../core/audioFx'
import { setWebAudioFxMode } from '../core/audioReactive'

const STORAGE_KEY = 'netease_player_audio_fx'

function loadMode(): AudioFxMode {
  try {
    return normalizeAudioFxMode(localStorage.getItem(STORAGE_KEY))
  } catch {
    return 'off'
  }
}

function applyMode(mode: AudioFxMode) {
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    // Session-only fallback
  }
  setWebAudioFxMode(mode)
  if (typeof window !== 'undefined') {
    void window.electronAPI?.hifiSetFx?.(mode)
  }
}

interface AudioFxStore {
  mode: AudioFxMode
  setMode: (mode: AudioFxMode) => void
  cycleMode: () => AudioFxMode
}

const initialMode = loadMode()
setWebAudioFxMode(initialMode)

export const useAudioFxStore = create<AudioFxStore>((set, get) => ({
  mode: initialMode,

  setMode: (mode) => {
    const next = normalizeAudioFxMode(mode)
    if (get().mode === next) return
    applyMode(next)
    set({ mode: next })
  },

  cycleMode: () => {
    const next = nextAudioFxMode(get().mode)
    applyMode(next)
    set({ mode: next })
    return next
  },
}))

export function selectAudioFxRate(state: AudioFxStore): number {
  return getAudioFxRate(state.mode)
}

export function selectAudioFxLabel(state: AudioFxStore): string {
  return getAudioFxOption(state.mode).label
}
