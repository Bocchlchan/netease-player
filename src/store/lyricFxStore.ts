import { create } from 'zustand'
import {
  ALL_FX_ENGINES,
  drawNextUnseenEngine,
  FX_ENGINE_LIST,
  FX_GROUPS,
  isConcreteFxId,
  markEngineSeen,
  normalizeSeenHistory,
  resolveLegacyFxMode,
  type FxEngine,
} from '../core/lyricFxPresets'

export type LyricFxMode = 'off' | 'random' | 'random_10s' | FxEngine

export { ALL_FX_ENGINES, FX_ENGINE_LIST, FX_GROUPS }

const STORAGE_KEY = 'netease_player_lyric_fx'
const SEEN_STORAGE_KEY = 'netease_player_lyric_fx_seen'

function readStoredMode(): LyricFxMode {
  try {
    return resolveLegacyFxMode(localStorage.getItem(STORAGE_KEY))
  } catch {
    return 'off'
  }
}

function readStoredSeenHistory(): FxEngine[] {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return normalizeSeenHistory(parsed)
    }
  } catch {
    // ignore storage errors
  }
  return []
}

function writeStoredSeenHistory(history: FxEngine[]): void {
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(history))
  } catch {
    // ignore storage errors
  }
}

interface LyricFxState {
  mode: LyricFxMode
  seenHistory: FxEngine[]
  paramSeed: number
  lastRandomId: FxEngine | null
  setMode: (mode: string) => void
  drawRandomMode: (avoidId?: FxEngine | null) => FxEngine
  randomizeParams: () => void
  resetSeenHistory: () => void
}

export const useLyricFxStore = create<LyricFxState>((set, get) => ({
  mode: readStoredMode(),
  seenHistory: readStoredSeenHistory(),
  paramSeed: 0,
  lastRandomId: null,
  setMode: (mode) => {
    const normalized = resolveLegacyFxMode(mode)
    try {
      localStorage.setItem(STORAGE_KEY, normalized)
    } catch {
      // ignore storage errors
    }
    if (isConcreteFxId(normalized)) {
      const nextHistory = markEngineSeen(get().seenHistory, normalized)
      writeStoredSeenHistory(nextHistory)
      set({ mode: normalized, seenHistory: nextHistory, paramSeed: 0 })
    } else {
      set({ mode: normalized, paramSeed: 0 })
    }
  },
  drawRandomMode: (avoidId) => {
    const { seenHistory, lastRandomId, paramSeed } = get()
    const { nextId, seenHistory: nextHistory } = drawNextUnseenEngine(
      seenHistory,
      avoidId ?? lastRandomId,
    )
    writeStoredSeenHistory(nextHistory)
    const nextSeed = ((paramSeed + 0x9e3779b1) >>> 0) || 1
    set({ seenHistory: nextHistory, lastRandomId: nextId, paramSeed: nextSeed })
    return nextId
  },
  randomizeParams: () => {
    set((state) => ({ paramSeed: ((state.paramSeed + 0x9e3779b1) >>> 0) || 1 }))
  },
  resetSeenHistory: () => {
    try {
      localStorage.removeItem(SEEN_STORAGE_KEY)
    } catch {
      // ignore storage errors
    }
    set({ seenHistory: [], lastRandomId: null })
  },
}))
