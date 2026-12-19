import { create } from 'zustand'
import { setEqualizerParams } from '../core/audioReactive'
import {
  clampBandDb,
  detectPresetId,
  EQ_BANDS,
  EQ_PRESETS,
  normalizeGains,
  type EqPresetId,
} from '../core/equalizer'

const STORAGE_KEY = 'netease_player_equalizer'

interface PersistedEq {
  enabled: boolean
  presetId: EqPresetId
  gains: number[]
}

function loadEqState(): PersistedEq {
  const flatGains = EQ_BANDS.map(() => 0)
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { enabled: false, presetId: 'flat', gains: flatGains }
    const parsed = JSON.parse(raw) as Partial<PersistedEq>
    const gains = normalizeGains(parsed.gains)
    const presetId = detectPresetId(gains)
    return {
      enabled: Boolean(parsed.enabled),
      presetId,
      gains,
    }
  } catch {
    return { enabled: false, presetId: 'flat', gains: flatGains }
  }
}

function saveEqState(next: PersistedEq) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
  }
  setEqualizerParams(next.enabled, next.gains)
  if (typeof window !== 'undefined') {
    void window.electronAPI?.hifiSetEq?.(next.enabled, next.gains)
  }
}

interface EqualizerStore extends PersistedEq {
  setEnabled: (enabled: boolean) => void
  applyPreset: (id: Exclude<EqPresetId, 'custom'>) => void
  setBandGain: (index: number, db: number) => void
  resetEqualizer: () => void
}

const initial = loadEqState()
setEqualizerParams(initial.enabled, initial.gains)

export const useEqualizerStore = create<EqualizerStore>((set, get) => ({
  ...initial,

  setEnabled: (enabled) => {
    const next = { enabled, presetId: get().presetId, gains: get().gains }
    saveEqState(next)
    set({ enabled })
  },

  applyPreset: (id) => {
    const preset = EQ_PRESETS.find((item) => item.id === id)
    if (!preset) return
    const gains = [...preset.gains]
    const next: PersistedEq = {
      enabled: id === 'flat' ? false : true,
      presetId: id,
      gains,
    }
    saveEqState(next)
    set(next)
  },

  setBandGain: (index, db) => {
    const cur = get().gains
    if (index < 0 || index >= cur.length) return
    const gains = cur.slice()
    gains[index] = clampBandDb(db)
    const presetId = detectPresetId(gains)
    const enabled = presetId === 'flat' ? get().enabled : true
    const next: PersistedEq = { enabled, presetId, gains }
    saveEqState(next)
    set(next)
  },

  resetEqualizer: () => {
    const gains = EQ_BANDS.map(() => 0)
    const next: PersistedEq = { enabled: false, presetId: 'flat', gains }
    saveEqState(next)
    set(next)
  },
}))
