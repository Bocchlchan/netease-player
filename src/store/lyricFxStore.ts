import { create } from 'zustand'
import {
  drawNextFromShuffleBag,
  FX_GROUPS,
  FX_PRESETS,
  isConcreteFxId,
} from '../core/lyricFxPresets'

export type LyricFxMode = string

export { FX_GROUPS, FX_PRESETS }

const STORAGE_KEY = 'netease_player_lyric_fx'
const BAG_STORAGE_KEY = 'netease_player_lyric_fx_bag'

function readStoredMode(): LyricFxMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'off' || raw === 'random' || (raw && isConcreteFxId(raw))) {
      return raw
    }
  } catch {
    // ignore storage errors
  }
  return 'off'
}

function readStoredBag(): string[] {
  try {
    const raw = localStorage.getItem(BAG_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is string => typeof id === 'string' && isConcreteFxId(id))
    }
  } catch {
    // ignore storage errors
  }
  return []
}

function writeStoredBag(bag: string[]): void {
  try {
    localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(bag))
  } catch {
    // ignore storage errors
  }
}

interface LyricFxState {
  mode: LyricFxMode
  shuffleBag: string[]
  lastRandomId: string | null
  setMode: (mode: LyricFxMode) => void
  drawRandomMode: (avoidId?: string | null) => string
}

export const useLyricFxStore = create<LyricFxState>((set, get) => ({
  mode: readStoredMode(),
  shuffleBag: readStoredBag(),
  lastRandomId: null,
  setMode: (mode) => {
    const normalized = mode === 'off' || mode === 'random' || isConcreteFxId(mode) ? mode : 'off'
    try {
      localStorage.setItem(STORAGE_KEY, normalized)
    } catch {
      // ignore storage errors
    }
    set({ mode: normalized })
  },
  drawRandomMode: (avoidId) => {
    const { shuffleBag, lastRandomId } = get()
    const { nextId, remainingBag } = drawNextFromShuffleBag(
      shuffleBag,
      avoidId ?? lastRandomId,
    )
    writeStoredBag(remainingBag)
    set({ shuffleBag: remainingBag, lastRandomId: nextId })
    return nextId
  },
}))
