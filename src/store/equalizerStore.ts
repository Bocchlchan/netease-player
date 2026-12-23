import { create } from 'zustand'
import { setEqualizerParams } from '../core/audioReactive'
import { flatConfig, normalizeBand, outputGain, parseConfig, type EqConfig } from '../core/equalizer'

const STORAGE_KEY = 'netease_player_advanced_eq'
function load(): EqConfig {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) return parseConfig(saved)
    const legacy = JSON.parse(localStorage.getItem('netease_player_equalizer') || 'null')
    if (legacy?.gains?.length === 10) {
      return { ...flatConfig(), enabled: legacy.enabled, bands: [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((frequency, i) => normalizeBand({
        enabled: true, frequency, gain: legacy.gains[i], type: i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking', q: i === 0 || i === 9 ? 0.7 : 1.4,
      })) }
    }
  } catch {}
  return flatConfig()
}
interface EqStore {
  config: EqConfig
  past: EqConfig[]
  future: EqConfig[]
  apply: (config: EqConfig) => void
  undo: () => void
  redo: () => void
}

function sync(config: EqConfig) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
  setEqualizerParams(config)
  void window.electronAPI?.hifiSetEq?.(config.enabled, config.bands, outputGain(config))
}
const initial = load()
setEqualizerParams(initial)
export const useEqualizerStore = create<EqStore>((set, get) => ({
  config: initial, past: [], future: [],
  apply: (config) => {
    const current = get()
    if (JSON.stringify(config) === JSON.stringify(current.config)) return
    sync(config)
    set({ config, past: [...current.past.slice(-99), current.config], future: [] })
  },
  undo: () => {
    const { past, config, future } = get()
    const previous = past.at(-1)
    if (!previous) return
    sync(previous)
    set({ config: previous, past: past.slice(0, -1), future: [config, ...future] })
  },
  redo: () => {
    const { past, config, future } = get()
    const next = future[0]
    if (!next) return
    sync(next)
    set({ config: next, past: [...past, config], future: future.slice(1) })
  },
}))
