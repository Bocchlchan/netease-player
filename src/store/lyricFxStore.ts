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
  lastRandomId: FxEngine | null
  setMode: (mode: string) => void
  drawRandomMode: (avoidId?: FxEngine | null) => FxEngine
}

export const useLyricFxStore = create<LyricFxState>((set, get) => ({
  mode: readStoredMode(),
  seenHistory: readStoredSeenHistory(),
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
      set({ mode: normalized, seenHistory: nextHistory })
    } else {
      set({ mode: normalized })
    }
  },
  drawRandomMode: (avoidId) => {
    const { seenHistory, lastRandomId } = get()
    const { nextId, seenHistory: nextHistory } = drawNextUnseenEngine(
      seenHistory,
      avoidId ?? lastRandomId,
    )
    writeStoredSeenHistory(nextHistory)
    set({ seenHistory: nextHistory, lastRandomId: nextId })
    return nextId
  },
}))
