import { create } from 'zustand'
import { reapplyCurrentAdaptiveTheme, setAmbientIntensityOverride } from '../core/colorExtractor'

const STORAGE_KEY = 'netease_player_appearance'

interface AppearanceData {
  ambientIntensity: number
}

function loadAppearance(): AppearanceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ambientIntensity: 1 }
    const parsed = JSON.parse(raw) as Partial<AppearanceData>
    const intensity =
      typeof parsed.ambientIntensity === 'number' && Number.isFinite(parsed.ambientIntensity)
        ? Math.max(0, Math.min(2, parsed.ambientIntensity))
        : 1
    return { ambientIntensity: intensity }
  } catch {
    return { ambientIntensity: 1 }
  }
}

function saveAppearance(next: AppearanceData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
  }
  setAmbientIntensityOverride(next.ambientIntensity)
  reapplyCurrentAdaptiveTheme()
}

interface AppearanceStore extends AppearanceData {
  setAmbientIntensity: (value: number) => void
  resetAppearance: () => void
}

const initial = loadAppearance()
setAmbientIntensityOverride(initial.ambientIntensity)

export const useAppearanceStore = create<AppearanceStore>((set) => ({
  ...initial,

  setAmbientIntensity: (value) => {
    const clamped = Number(Math.max(0, Math.min(2, value)).toFixed(2))
    const next = { ambientIntensity: clamped }
    saveAppearance(next)
    set(next)
  },

  resetAppearance: () => {
    const next = { ambientIntensity: 1 }
    saveAppearance(next)
    set(next)
  },
}))
