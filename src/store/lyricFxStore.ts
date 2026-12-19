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
const SYNC_COVER_STORAGE_KEY = 'netease_player_lyric_fx_sync_cover'

function isValidMode(raw: string | null): raw is LyricFxMode {
  return raw === 'off' || raw === 'random' || raw === 'random_10s' || Boolean(raw && isConcreteFxId(raw))
}

function readStoredMode(): LyricFxMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (isValidMode(raw)) {
      return raw
    }
  } catch {
    // ignore storage errors
  }
  return 'off'
}

function readStoredSyncCover(): boolean {
  try {
    return localStorage.getItem(SYNC_COVER_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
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
  syncCoverColors: boolean
  variantSeed: number
  shuffleBag: string[]
  lastRandomId: string | null
  setMode: (mode: LyricFxMode) => void
  setSyncCoverColors: (enabled: boolean) => void
  nextVariant: () => void
  drawRandomMode: (avoidId?: string | null) => string
}

export const useLyricFxStore = create<LyricFxState>((set, get) => ({
  mode: readStoredMode(),
  syncCoverColors: readStoredSyncCover(),
  variantSeed: 0,
  shuffleBag: readStoredBag(),
  lastRandomId: null,
  setMode: (mode) => {
    const normalized = isValidMode(mode) ? mode : 'off'
    try {
      localStorage.setItem(STORAGE_KEY, normalized)
    } catch {
      // ignore storage errors
    }
    set({ mode: normalized, variantSeed: 0 })
  },
  setSyncCoverColors: (enabled) => {
    try {
      localStorage.setItem(SYNC_COVER_STORAGE_KEY, String(enabled))
    } catch {
      // ignore storage errors
    }
    set({ syncCoverColors: enabled })
  },
  nextVariant: () => {
    try {
      localStorage.setItem(SYNC_COVER_STORAGE_KEY, 'false')
    } catch {
      // ignore storage errors
    }
    set((state) => {
      const next = ((state.variantSeed + 0x9e3779b1) >>> 0) || 1
      return { variantSeed: next, syncCoverColors: false }
    })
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
